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
  "scenes": [{"name":"","desc":""}],
  "props": [{"name":"","desc":""}],
  "panels": [{"shot":"","angle":"","framing":"","scene":"","sceneAsset":"","props":[],"axis":"","stage":[{"name":"","side":"L"}],"action":"","beat":"dialogue","importance":3,"dialogue":[{"type":"speech","speaker":"","text":"","offscreen":false}]}]
}

【字段规则】
- shot：只能从 大远景 / 远景 / 全景 / 中景 / 中近景 / 近景 / 特写 / 大特写 里选一个。
- angle：机位角度，只能从 平视 / 俯拍 / 仰拍 / 过肩 / 荷兰角(倾斜) / 主观视角 里选一个。相邻两格不许重复同一个 angle，连续三格至少出现两种角度。
- framing：这一格拍什么，只能从 建立环境 / 人物关系 / 单人推进 / 情绪特写 / 物件特写 / 反应镜头 里选一个。连续三格不许都是"单人推进"，对话段里至少每三格插一个 物件特写 或 反应镜头。
- scene：地点·时间·氛围，≤20 字，例："长安城 雪夜 街口 冷蓝月光"。
- action：画面描述 40~80 字。必须写清：主体人物在画面中的位置与朝向、正在做的动作、表情、关键道具、背景环境、光线方向。不要写台词，不要写心理活动，不要出现"镜头/分镜/画面"这类元词，只写画得出来的东西。
- beat：这一格的情节功能，只能选 dialogue(对话/交锋) / action(动作/追逐/打斗) / scene(环境空镜/交代) / emotion(情绪/特写/静止) / turn(反转/揭示/高潮)。它决定排版时自动匹配哪种宫格。
- importance：1~5。5=整页大格（情绪爆发/动作高潮/关键反转）；4=半页大格（重要场面）；3=常规推进；1~2=小格过渡或细节特写。
- dialogue：0~2 条，一条一句，不要把两句塞进一个气泡。type 取 speech(对话) / thought(心声，画成云朵气泡) / shout(喊叫，画成爆炸框) / whisper(气声、耳语，画成虚线框) / narration(旁白，画成方框) / sfx(拟声，如"砰——""哗啦"，最多 4 个字)。speaker 用角色名，旁白填"旁白"，拟声填"音效"。单条 ≤30 字，口语化，可精简但不得改意。文本里不要带引号、不要带"某某说："前缀。
- scenes：本段出现的**稳定场景**，每个场景只定义一次，名字要短（例："城西旧巷"、"灶房"、"祠堂天井"），desc 写 30~60 字的场景设定：建筑材质与年代、主要陈设、光线方向、色调与天气。同一个地点在不同段落必须复用同一个名字，不许换叫法。
- props：本段出现的**可辨识道具**，名字要短（例："乌木盒"、"油纸伞"、"蓝布包"），desc 写 20~40 字：材质、尺寸手感、颜色、磨损或标记。只在剧情确实依赖它时输出，路人物件不要列。
- sceneAsset：这一格发生在哪个 scene，必须逐字等于 scenes 里的某个 name。
- props：这一格里**看得见**的道具名数组，值必须来自 props 列表；没有就给 []。
- characters：本段出现的角色。appearance 必须是可画的固定特征，按这个顺序写死、一格都不许改：①性别+年龄段（例：六十多岁的男性老人）②发型发色（用短 tag，如 黑长直 / 银白短发 / 高马尾）③瞳色 ④体型 ⑤服装（写清颜色与版型）⑥一个辨识标记（痣 / 疤 / 固定发饰 / 眼镜 / 拐杖这类一眼能认出的东西）。这些是跨格保持同一张脸的锚点，不要写性格和气质，一次写死，后续绘制要靠它保持一致性；identity 写身份。
- stage：这一格里**真正出现在画面中**的人，以及他在观众眼里的左右位置。side 只填 L / C / R（L=画面左三分之一，C=正中，R=画面右三分之一）。单人构图填一个人即可，空镜填 []。
- axis：轴线编号。同一场戏、同一组人物、镜头没有跨过人物连线时，写同一个字符串（例："巷口·门外"）。一旦换场、换机位到对面、或新场面，换一个新的字符串。
- dialogue[].offscreen：说话人**不在本格画面里**（画外音、电话、门后的人）时填 true，否则 false。

【站位与轴线硬规则，违反就会越轴穿帮】
1. 同一个 axis 里，同一个人物的 side 必须**一路不变**：上一格苏晚在 L、老人在 R，这一格（同 axis）仍然是 L 和 R。
2. 不许在相邻两格里把两个人物的左右对调。确实需要"反打"时，中间插一格中性机位（两人正面并排、都不在三分之一线上，side 写 C），并且这一格换成新的 axis。
3. 两人同格时，一个人 L 另一个就必须是 R，禁止把两个人都写成 L。
4. 单人特写：说话的人给 C 或 L/R，但必须和该 axis 里他固定的那一边一致（他在 L 就一直 L）。
5. 说话人不在画面里，把该条 dialogue 标 offscreen:true，不要硬把人塞进 stage。

【分镜原则】
1. 严格按原文顺序，不遗漏情节，不新增剧情，不改人名。
2. 节奏：情绪高点用大格少字；对话密集处用多个小格；动作过程拆成连续 2~3 格。
3. 相邻格的景别 / 机位要有变化，避免连续同景别。
4. 一格只讲一件事。
5. ${DENSITY[density]?.hint || DENSITY.normal.hint}；一页约 4~6 格。

【人物一致性硬规则】
1. 同一个角色在全书只有一份 appearance，出现多次也只用这一份，禁止每格微调发色、发型、衣服。
2. 每一格都必须能靠 appearance 里的辨识标记认出是同一个人。
3. 角色第一次出场时把外观写全，之后只写"谁、在哪、做什么"，不要再重写外貌。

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
      type: ['speech', 'thought', 'shout', 'whisper', 'narration', 'sfx'].includes(d.type) ? d.type : 'speech',
      speaker: String(d.speaker || d.name || '').trim() || '旁白',
      text: String(d.text || d.line || '').trim().slice(0, 60),
      offscreen: !!d.offscreen,
      side: '',
    }))
    .filter(d => d.text);
  const stage = (Array.isArray(raw?.stage) ? raw.stage : [])
    .map(x => ({
      name: String(x?.name || x?.who || '').trim(),
      side: /^(l|left|左)/i.test(String(x?.side || '')) ? 'L'
        : /^(r|right|右)/i.test(String(x?.side || '')) ? 'R' : 'C',
    }))
    .filter(x => x.name)
    .slice(0, 4);
  return {
    id: uid('pn'),
    index,
    shot,
    angle: ['平视', '俯拍', '仰拍', '过肩', '荷兰角', '主观视角'].includes(raw?.angle) ? raw.angle : '',
    framing: ['建立环境', '人物关系', '单人推进', '情绪特写', '物件特写', '反应镜头'].includes(raw?.framing) ? raw.framing : '',
    axis: String(raw?.axis || raw?.axisKey || '').trim().slice(0, 24),
    stage,
    scene: String(raw?.scene || raw?.location || '').trim().slice(0, 40),
    action: String(raw?.action || raw?.desc || raw?.description || '').trim(),
    importance: imp,
    sceneAsset: String(raw?.sceneAsset || raw?.assetScene || '').trim().slice(0, 24),
    props: (Array.isArray(raw?.props) ? raw.props : [])
      .map(x => String(typeof x === 'string' ? x : x?.name || '').trim())
      .filter(Boolean).slice(0, 3),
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

function mergeAssets(list, incoming, idPrefix) {
  const map = new Map(list.map(x => [x.name, x]));
  (incoming || []).forEach((x) => {
    const name = String(x?.name || '').trim();
    if (!name) return;
    const desc = String(x?.desc || x?.description || x?.appearance || '').trim();
    if (map.has(name)) {
      const cur = map.get(name);
      if (desc && desc.length > (cur.desc || '').length) cur.desc = desc;
    } else {
      map.set(name, { id: uid(idPrefix), name, desc });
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
  let sceneAssets = [];
  let propAssets = [];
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
    sceneAssets = mergeAssets(sceneAssets, obj.scenes || obj.locations || [], 'sc');
    propAssets = mergeAssets(propAssets, obj.props || obj.items || [], 'pr');
    gotPanels.forEach(p => panels.push(normalizePanel(p, panels.length + 1)));
    prevTail = chunks[i].slice(-60);
  }

  panels = panels.map((p, i) => ({ ...p, index: i + 1 }));
  diversifyAngles(panels);
  applyAxis(panels);
  return { characters: chars, scenes: sceneAssets, props: propAssets, panels };
}

/**
 * 机位节奏：模型偷懒时会连续给同一个角度/同一种拍法，这里按节拍补位。
 * 规则：相邻格角度不同；对话段每三格至少一个物件特写或反应镜头。
 */
export function diversifyAngles(panels) {
  const ANGLES = ['平视', '俯拍', '仰拍', '过肩', '荷兰角'];
  panels.forEach((p, i) => {
    const prev = panels[i - 1]?.angle || '';
    if (!p.angle) {
      const pick = ANGLES.filter(a => a !== prev);
      p.angle = pick[(i * 2 + Math.floor(i / 3)) % pick.length];
    }
    if (p.angle === prev) {
      const pick = ANGLES.find(a => a !== prev);
      if (pick) p.angle = pick;
    }
    if (!p.framing) {
      if (p.beat === 'scene') p.framing = '建立环境';
      else if (p.beat === 'emotion') p.framing = '情绪特写';
      else if (p.beat === 'action') p.framing = '反应镜头';
      else if ((p.dialogue || []).length >= 2) p.framing = '人物关系';
      else p.framing = '单人推进';
    }
  });
  // 连续三格都是单人推进 → 中间那格改成反应/物件
  for (let i = 2; i < panels.length; i++) {
    const trio = panels.slice(i - 2, i + 1);
    if (trio.every(p => p.framing === '单人推进')) {
      trio[1].framing = '反应镜头';
      trio[1].shot = '特写';
    }
  }
  return panels;
}

/**
 * 轴线校准：同一条轴线内人物左右站位锁死；两人撞到同一边时把后来的挪开。
 * 台词顺手挂上说话人所在的 side，渲染时气泡才有正确的尾巴方向。
 */
export function applyAxis(panels) {
  const mem = new Map();          // axis -> Map(name -> side)
  let lastAxis = '';
  let lastTable = new Map();      // 上一格的站位，用来跨轴也尽量不翻面
  panels.forEach((p) => {
    const key = p.axis || lastAxis || `axis-${p.index}`;
    if (!p.axis) p.axis = key;
    if (!p.stage || !p.stage.length) {
      // 有台词没站位：按说话人顺序补一个，避免气泡没有方向
      const names = [...new Set((p.dialogue || []).map(d => d.speaker).filter(n => n && n !== '旁白'))];
      if (names.length) p.stage = names.slice(0, 3).map((n, i) => ({ name: n, side: names.length === 1 ? 'C' : (i % 2 ? 'R' : 'L') }));
    }
    const table = mem.get(key) || new Map();
    // 换轴但人还是这两个人（中间没有中性机位）→ 沿用上一格的左右，别突然翻面
    if (!mem.has(key)) {
      lastTable.forEach((sd, n) => {
        if (sd !== 'C' && p.stage.some(x => x.name === n) && !table.has(n)) table.set(n, sd);
      });
    }
    const used = new Set();
    p.stage.forEach((s) => {
      if (table.has(s.name)) s.side = table.get(s.name);
      if (s.side !== 'C' && used.has(s.side)) s.side = s.side === 'L' ? 'R' : 'L';
      if (s.side !== 'C') used.add(s.side);
    });
    p.stage.forEach((s) => { if (!table.has(s.name)) table.set(s.name, s.side); });
    // 两人一边一个才稳定；只有一个 C 时保留
    mem.set(key, table);
    lastTable = table;
    lastAxis = key;

    (p.dialogue || []).forEach((d) => {
      if (d.type === 'narration' || d.type === 'sfx') { d.side = ''; return; }
      const hit = p.stage.find(s => s.name === d.speaker);
      d.side = hit ? hit.side : '';
      if (!hit && p.stage.length) d.offscreen = true;
    });
  });
  return panels;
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

  const pushPanel = (opts) => {
    const dlg = opts.dialogue || [];
    const spk = [...new Set(dlg.map(d => d.speaker).filter(n => n && n !== '旁白' && n !== '音效'))];
    const stage = opts.stage || (spk.length
      ? [{ name: spk[0], side: 'L' }, ...(spk[1] ? [{ name: spk[1], side: 'R' }] : [])]
      : []);
    panels.push({
      id: uid('pn'),
      index: panels.length + 1,
      shot: opts.shot || shotCycle[panels.length % shotCycle.length],
      scene: opts.scene || '未标注场景',
      axis: opts.axis || opts.scene || '未标注场景',
      stage,
      action: opts.action,
      importance: opts.importance || 3,
      dialogue: dlg,
      img: '', status: 'idle', error: '',
    });
  };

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

  diversifyAngles(panels);
  applyAxis(panels);

  // 演示也要把资产拆出来，界面上才看得出三本册子怎么用
  const SCENE_MAP = [
    [/巷|街|路|门口|门外/, '窄巷街口', '青灰石墙、斑驳木门与湿冷石板地，侧逆光从巷口压进来，冷调，纵深清楚'],
    [/屋|房|堂|厅|桌|灶|室内/, '屋内堂前', '木构梁柱与旧窗棂，方桌条凳粗陶碗，光从单侧窗进来，暗部沉稳'],
    [/城|楼|墙|塔|门楼/, '城门楼', '夯土城墙与木构门楼，风把旗子吹得猎猎作响，远天低垂'],
    [/雨|夜|雪|雾/, '雨夜檐下', '雨幕与檐下滴水，远处灯火虚化，冷蓝与暖黄对比，空气潮湿'],
  ];
  const pickScene = (txt) => (SCENE_MAP.find(([re]) => re.test(txt)) || [])[1] || '未标注场景';
  const sceneDescOf = (name) => (SCENE_MAP.find(([, n]) => n === name) || [])[2] || '环境与天气延续，光线统一';
  const scenes = [...new Set(panels.map(p => pickScene(`${p.scene} ${p.action}`)))].slice(0, 5)
    .map(n => ({ id: uid('sc'), name: n, desc: `${n}：${sceneDescOf(n)}` }));
  const propHits = [...new Set((text.match(/油纸伞|乌木盒|铁盒|铜锁|灯笼|布包|木盒|旧信|玉佩/g) || []))].slice(0, 4);
  const props = propHits.map(n => ({ id: uid('pr'), name: n, desc: `${n}：旧物，边角有磨损，颜色沉稳，质感清楚` }));
  panels.forEach((p) => {
    p.sceneAsset = pickScene(`${p.scene} ${p.action}`);
    const hay = `${p.action || ''}${(p.dialogue || []).map(d => d.text).join('')}`;
    p.props = props.filter(x => hay.includes(x.name)).map(x => x.name);
  });
  return { characters: charList, scenes, props, panels };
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
