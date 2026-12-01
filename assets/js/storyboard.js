/* ============================================================
   storyboard.js —— 文本 → 分镜（提示词工程 + 合并 + 离线兜底）
   ============================================================ */

import { chatText, extractJSON } from './api.js';
import { SHOTS, uid } from './config.js';

const DENSITY = {
  lite: { per1k: 7, chars: 2200, hint: '每 1000 字约 6~8 格' },
  normal: { per1k: 10, chars: 1800, hint: '每 1000 字约 9~12 格' },
  dense: { per1k: 15, chars: 1500, hint: '每 1000 字约 13~18 格' },
};

export function buildSystemPrompt(style, density = 'normal') {
  return `你是「画格工坊」的资深漫画分镜师。你要把中文小说 / 剧本改写成可以直接交给画师绘制的漫画分镜，并输出严格 JSON。

【输出格式】只输出一个 JSON 对象，禁止 markdown 代码块，禁止任何解释文字：
{
  "characters": [{"name":"","identity":"","appearance":""}],
  "panels": [{"shot":"","scene":"","action":"","beat":"dialogue","importance":3,"dialogue":[{"type":"speech","speaker":"","text":""}]}]
}

【字段规则】
- shot：只能从 大远景 / 远景 / 全景 / 中景 / 中近景 / 近景 / 特写 / 大特写 里选一个。
- scene：地点·时间·氛围，≤20 字，例："长安城 雪夜 街口 冷蓝月光"。
- action：画面描述 40~80 字。必须写清：主体人物在画面中的位置与朝向、正在做的动作、表情、关键道具、背景环境、光线方向。不要写台词，不要写心理活动，不要出现"镜头/分镜/画面"这类元词，只写画得出来的东西。
- beat：这一格的情节功能，只能选 dialogue(对话/交锋) / action(动作/追逐/打斗) / scene(环境空镜/交代) / emotion(情绪/特写/静止) / turn(反转/揭示/高潮)。它决定排版时自动匹配哪种宫格。
- importance：1~5。5=整页大格（情绪爆发/动作高潮/关键反转）；4=半页大格（重要场面）；3=常规推进；1~2=小格过渡或细节特写。
- dialogue：0~2 条。type 取 speech(对话) / thought(心声) / shout(喊叫) / narration(旁白) / sfx(拟声，如"砰——""哗啦")。speaker 用角色名，旁白填"旁白"。单条 ≤30 字，口语化，可精简但不得改意。
- characters：本段出现的角色。appearance 必须是可画的固定特征（年龄、发型发色、瞳色、体型、服装、标志物/伤疤），一次写死，后续绘制要靠它保持一致性；identity 写身份。

【分镜原则】
1. 严格按原文顺序，不遗漏情节，不新增剧情，不改人名。
2. 节奏：情绪高点用大格少字；对话密集处用多个小格；动作过程拆成连续 2~3 格。
3. 相邻格的景别 / 机位要有变化，避免连续同景别。
4. 一格只讲一件事。
5. ${DENSITY[density]?.hint || DENSITY.normal.hint}；一页约 4~6 格。

【画风约定】后续画师会按「${style.name}」出图：${style.prefix}。你的 action 描述要贴合这种画风的画面语言。`;
}

/** 按段落 + 句末标点切块，避免切在句子中间 */
export function chunkText(text, maxChars = 1800) {
  const t = (text || '').replace(/\r\n/g, '\n').trim();
  if (!t) return [];
  if (t.length <= maxChars) return [t];

  const paras = t.split(/\n+/).filter(Boolean);
  const chunks = [];
  let buf = '';
  const push = () => { if (buf.trim()) chunks.push(buf.trim()); buf = ''; };

  for (const p of paras) {
    if ((buf + '\n' + p).length <= maxChars) { buf += (buf ? '\n' : '') + p; continue; }
    if (p.length <= maxChars) { push(); buf = p; continue; }
    // 超长段：按句切开
    const sents = p.split(/(?<=[。！？!?…」』”"])/);
    for (const s of sents) {
      if ((buf + s).length <= maxChars) buf += s;
      else { push(); buf = s; }
    }
  }
  push();
  return chunks;
}

function normalizePanel(raw, index) {
  const shot = SHOTS.includes(raw?.shot) ? raw.shot : '中景';
  const imp = Math.max(1, Math.min(5, Number(raw?.importance) || 3));
  const dialogue = (Array.isArray(raw?.dialogue) ? raw.dialogue : [])
    .filter(d => d && (d.text || d.line))
    .slice(0, 3)
    .map(d => ({
      type: ['speech', 'thought', 'shout', 'narration', 'sfx'].includes(d.type) ? d.type : 'speech',
      speaker: String(d.speaker || d.name || '').trim() || '旁白',
      text: String(d.text || d.line || '').trim().slice(0, 60),
    }))
    .filter(d => d.text);
  return {
    id: uid('pn'),
    index,
    shot,
    scene: String(raw?.scene || raw?.location || '').trim().slice(0, 40),
    action: String(raw?.action || raw?.desc || raw?.description || '').trim(),
    importance: imp,
    beat: ['dialogue', 'action', 'scene', 'emotion', 'turn'].includes(raw?.beat) ? raw.beat : guessBeat(raw, imp),
    dialogue,
    img: '',
    status: 'idle',
    error: '',
  };
}

/** 模型没给 beat 时按字面猜一个，保证宫格匹配不落空 */
function guessBeat(raw, imp) {
  const t = `${raw?.action || ''} ${raw?.scene || ''}`;
  if (imp >= 5 || /转身|回头|原来|竟是|突然|猛地|竟然|破门|揭开/.test(t)) return 'turn';
  if (/跑|冲|打|斩|劈|踹|挥|扑|撞|踢|抓|撕|爆炸/.test(t)) return 'action';
  if ((raw?.dialogue || []).length) return 'dialogue';
  if (/没有|空无|只有|寂静|雪落|远处|街|房间|厅|窗/.test(t) && t.length < 46) return 'scene';
  return 'emotion';
}

function mergeCharacters(list, incoming) {
  const map = new Map(list.map(c => [c.name, c]));
  (incoming || []).forEach(c => {
    const name = String(c?.name || '').trim();
    if (!name) return;
    const appearance = String(c?.appearance || '').trim();
    const identity = String(c?.identity || c?.role || '').trim();
    if (map.has(name)) {
      const cur = map.get(name);
      if (appearance && appearance.length > (cur.appearance || '').length) cur.appearance = appearance;
      if (identity && !cur.identity) cur.identity = identity;
    } else {
      map.set(name, { id: uid('ch'), name, identity, appearance });
    }
  });
  return [...map.values()];
}

/**
 * 整篇拆分镜
 * @returns {Promise<{characters:Array, panels:Array}>}
 */
export async function splitStoryboard({ cfg, text, style, density = 'normal', characters = [], onProgress, signal }) {
  const D = DENSITY[density] || DENSITY.normal;
  const chunks = chunkText(text, D.chars);
  const system = buildSystemPrompt(style, density);
  let chars = characters.slice();
  let panels = [];
  let prevTail = '';

  for (let i = 0; i < chunks.length; i++) {
    onProgress?.({ stage: 'split', current: i + 1, total: chunks.length });
    const known = chars.length
      ? `\n\n【已确立的角色设定，必须沿用，不要重复定义】\n${chars.map(c => `- ${c.name}（${c.identity || '角色'}）：${c.appearance || '外观待定'}`).join('\n')}`
      : '';
    const ctx = prevTail ? `\n\n【上文结尾，仅供衔接，不要重复出格】\n…${prevTail}` : '';
    const user = `【本段原文，第 ${i + 1}/${chunks.length} 段】\n"""\n${chunks[i]}\n"""${known}${ctx}\n\n请按要求输出 JSON。只输出本段对应的 panels。`;

    const raw = await chatText(cfg, { system, user, temperature: 0.75, maxTokens: 4096, json: true, signal });
    let obj;
    try {
      obj = extractJSON(raw);
    } catch (e) {
      throw new Error(`第 ${i + 1} 段解析失败：${e.message}`);
    }
    const gotChars = obj.characters || obj.char || [];
    const gotPanels = obj.panels || obj.shots || obj.storyboard || [];
    if (!Array.isArray(gotPanels) || !gotPanels.length) {
      throw new Error(`第 ${i + 1} 段没有拿到分镜（模型返回结构不对）`);
    }
    chars = mergeCharacters(chars, gotChars);
    gotPanels.forEach(p => panels.push(normalizePanel(p, panels.length + 1)));
    prevTail = chunks[i].slice(-60);
  }

  panels = panels.map((p, i) => ({ ...p, index: i + 1 }));
  return { characters: chars, panels };
}

/* ============================================================
   离线演示：本地规则拆镜（不花额度，先看排版效果）
   ============================================================ */

const NAME_RE = /([\u4e00-\u9fa5]{2,3})(?:说|道|问|喊|低声|轻声|冷笑|笑道|开口|喝道|喃喃)/g;
const QUOTE_RE = /[“「"]([^”」"]{1,40})[”」"]/g;

export function demoStoryboard({ text, density = 'normal' }) {
  const targetLen = { lite: 95, normal: 62, dense: 42 }[density] || 62;
  const clean = (text || '').replace(/\r/g, '').trim();

  // 章标题单独拎出来做第一格旁白
  const lines = clean.split(/\n+/).map(s => s.trim()).filter(Boolean);
  let heading = '';
  const bodyLines = [];
  lines.forEach(l => {
    if (!heading && /^第[一二三四五六七八九十百零\d]+[章回节]/.test(l) && l.length <= 26) heading = l;
    else bodyLines.push(l);
  });
  const body = bodyLines.join('\n') || clean;

  const sentences = body.split(/(?<=[。！？!?…])/).map(s => s.trim()).filter(s => s.length > 1);
  const src = sentences.length ? sentences : [body];

  // 角色粗提：名字 + 说话动词
  const names = new Map();
  for (const m of body.matchAll(NAME_RE)) names.set(m[1], (names.get(m[1]) || 0) + 1);
  const sorted = [...names.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 6);
  const looks = [
    '二十出头，黑发用素色发带束起，眉眼清冷，深灰长衫，右眉尾一道浅疤',
    '同龄，乌发垂肩，杏眼薄唇，月白对襟外衫，右手腕缠黑绳',
    '四十上下，鬓角斑白，鹰钩鼻，深褐官袍，腰间挂一枚旧铜牌',
    '十七八岁，短发凌乱，圆眼，粗布短打，背一柄过长的小刀',
  ];
  const charList = sorted.map((n, i) => ({
    id: uid('ch'), name: n, identity: i === 0 ? '主角' : (i === 1 ? '关键角色' : '登场角色'),
    appearance: looks[i % looks.length],
  }));

  // 按长度聚合句子成格
  const groups = [];
  let buf = '';
  for (const s of src) {
    if (buf && (buf + s).length > targetLen) { groups.push(buf); buf = s; }
    else buf += s;
  }
  if (buf.trim()) groups.push(buf);

  const shotCycle = ['全景', '中景', '近景', '中近景', '特写', '远景', '中景', '大远景'];
  const sceneWords = /[^，。；！？\s]{2,10}?(?:里|中|上|下|前|后|口|边|外|内|处)/;
  const panels = [];

  const pushPanel = (opts) => panels.push({
    id: uid('pn'),
    index: panels.length + 1,
    shot: opts.shot || shotCycle[panels.length % shotCycle.length],
    scene: opts.scene || '未标注场景',
    action: opts.action,
    importance: opts.importance || 3,
    dialogue: opts.dialogue || [],
    img: '', status: 'idle', error: '',
  });

  if (heading) {
    pushPanel({
      shot: '大远景',
      scene: heading.replace(/\s+/g, ' '),
      action: '建立镜头：交代故事发生的时代与地点，建筑与天光占据画面，人影极小，空气里浮着细雪或尘埃，光线从侧后方压过来',
      importance: 4,
      dialogue: [{ type: 'narration', speaker: '旁白', text: heading.replace(/^第[一二三四五六七八九十百零\d]+[章回节]\s*/, '') || heading }],
    });
  }

  groups.forEach((g, gi) => {
    const quotes = [...g.matchAll(QUOTE_RE)].map(m => m[1]);
    const speakerHit = g.match(NAME_RE);
    const speaker = speakerHit ? speakerHit[1] : (charList[0]?.name || '旁白');
    const other = charList.find(c => c.name !== speaker)?.name || '旁白';
    const hasBang = /[！!]|轰|砰|炸|喊|冲|砸|碎|猛地/.test(g);
    const calm = /静静|轻轻|缓慢|悄然|沉默|缓缓/.test(g);
    const importance = hasBang ? 5 : (quotes.length ? 4 : (calm ? 2 : 3));

    const sceneGuess = (g.match(sceneWords) || [])[0] || (panels[panels.length - 1]?.scene || '未标注场景');
    const side = gi % 2 ? '右三分线' : '左三分线';
    const bodyTxt = g.replace(/[“”「」]/g, '').slice(0, 52);

    const dialogue = [];
    if (quotes.length) {
      dialogue.push({ type: hasBang ? 'shout' : 'speech', speaker, text: quotes[0].slice(0, 28) });
      if (quotes.length > 1 && dialogue.length < 2) {
        dialogue.push({ type: 'speech', speaker: other, text: quotes[1].slice(0, 28) });
      }
    } else if (gi % 3 === 2) {
      dialogue.push({ type: 'narration', speaker: '旁白', text: bodyTxt.slice(0, 26) });
    }
    if (hasBang && gi % 2 === 0) dialogue.push({ type: 'sfx', speaker: '音效', text: '砰——' });

    pushPanel({
      action: `主体位于${side}，${bodyTxt}；背景延续该场景的环境与天气，侧逆光勾出轮廓，衣料褶皱与发丝有细节，构图留出上方空间给气泡`,
      scene: String(sceneGuess).slice(0, 20),
      importance,
      dialogue: dialogue.slice(0, 3),
    });
  });

  return { characters: charList, panels };
}

/* ---------------- 分镜表导出 ---------------- */

export function sheetToCSV(project) {
  const esc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const head = ['序号', '景别', '场景', '画面描述', '重要度', '台词/旁白'];
  const rows = project.panels.map(p => [
    p.index, p.shot, p.scene, p.action, p.importance,
    (p.dialogue || []).map(d => `${d.speaker}：${d.text}`).join(' / '),
  ].map(esc).join(','));
  return '\uFEFF' + [head.map(esc).join(','), ...rows].join('\r\n');
}
