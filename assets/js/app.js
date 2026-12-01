/* ============================================================
   app.js —— 交互编排
   ============================================================ */

import {
  STYLES, BEATS, DEFAULT_CFG, PRESETS, STORAGE, LS, uid, clamp, sleep,
  TEXT_MODEL_HINTS, IMAGE_MODEL_HINTS,
} from './config.js';
import { normalizeBase, listModels, genImage, imageToDataURL, pickSize, locateFaces } from './api.js';
import { autoLayout, candidatesFor, byId, cellAspect } from './layout.js';
import { renderPage, pageToBlob } from './render.js';
import { splitStoryboard, demoStoryboard, sheetToCSV, chunkText, applyAxis } from './storyboard.js';
import { makeZip, blobToU8 } from './zip.js';
import { makeDemoImage } from './demo.js';
import { putImage, getImage, delImage } from './store.js';
import { initFx, moveStepInk, setMotion } from './fx.js';

/* ---------------- 状态 ---------------- */

const state = {
  cfg: { ...DEFAULT_CFG, ...LS.get(STORAGE.cfg, {}) },
  project: LS.get(STORAGE.project, null),
  imgCache: new Map(),
  thumbs: new Map(),
  step: 1,
  zoom: 1,
  activePage: 0,
  busy: false,
  abort: null,
  lastError: '',
  libFilter: 'all',
  libItem: null,
  styleGroup: 'all',
};

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ---------------- 工具 ---------------- */

function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => {
    el.style.transition = 'opacity .3s, transform .3s';
    el.style.opacity = '0';
    el.style.transform = 'translateY(8px)';
    setTimeout(() => el.remove(), 320);
  }, type === 'err' ? 6000 : 3200);
}

function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

const safeName = (s) => (s || '未命名').replace(/[\\/:*?"<>|]/g, '_').slice(0, 40);

/** 大图压到 1400px JPEG，省内存也省 IndexedDB 体积 */
function shrinkDataURL(dataUrl, max = 1400, quality = 0.9) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      if (scale >= 1 && dataUrl.length < 900000) return resolve(dataUrl);
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      try { resolve(c.toDataURL('image/jpeg', quality)); } catch { resolve(dataUrl); }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function styleOf(id) {
  return STYLES.find(s => s.id === id) || STYLES[0];
}

function ensureProject() {
  if (!state.project) {
    state.project = {
      title: '', sourceType: 'novel', text: '', styleId: 'manga_bw',
      format: 'page', density: 'normal', lang: 'zh',
      characters: [], assets: { scenes: [], props: [] }, panels: [], pages: [], updatedAt: Date.now(),
    };
  }
  return state.project;
}

let saveTimer = null;
function persistProject() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const p = state.project;
    if (!p) return;
    try {
      LS.set(STORAGE.project, { ...p, updatedAt: Date.now() });
    } catch {
      // 图片太多超出配额：去掉图像再存
      const slim = { ...p, panels: p.panels.map(x => ({ ...x, img: '', hasImg: !!x.hasImg })) };
      try { LS.set(STORAGE.project, { ...slim, updatedAt: Date.now() }); } catch {}
    }
  }, 700);
}

/* ---------------- 图片缓存 ---------------- */

function imageEl(panel) {
  if (!panel.img) return null;
  const rec = state.imgCache.get(panel.id);
  if (rec && rec.src === panel.img) return rec.el;
  const el = new Image();
  el.decoding = 'async';
  el.onload = () => scheduleRepaint();
  el.src = panel.img;
  state.imgCache.set(panel.id, { src: panel.img, el });
  return el;
}

/* ---------------- 页面渲染 ---------------- */

let rafId = 0;
function scheduleRepaint() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => { rafId = 0; repaint(); });
}

function repaint() {
  const host = $('#pagesHost');
  const empty = $('#emptyPaper');
  const p = state.project;
  const hasPages = p && p.pages && p.pages.length && p.panels.length;

  if (!hasPages) {
    host.innerHTML = '';
    empty.style.display = 'flex';
    $('#canvasLabel').textContent = '页面预览';
    return;
  }
  empty.style.display = 'none';

  const map = new Map(p.panels.map(x => [x.id, x]));
  const style = styleOf(p.styleId);
  const images = new Map();
  p.panels.forEach(x => { const el = imageEl(x); if (el) images.set(x.id, el); });

  const frag = document.createDocumentFragment();
  p.pages.forEach((page, i) => {
    const pagePanels = page.panelIds.map(id => map.get(id)).filter(Boolean);
    const cv = renderPage({
      page, panels: pagePanels, images,
      width: 960,
      bubbleFont: Number($('#rngBubble')?.value || 24) * 1.6,
      inkWidth: Number($('#selInk')?.value || 3.6) * 1.55,
      ...craftOpts(),
      bw: style.bw,
      pageNo: i + 1,
    });
    cv.style.width = Math.round(560 * state.zoom) + 'px';
    const card = document.createElement('div');
    card.className = 'page-card';
    card.dataset.page = i;
    card.appendChild(cv);
    const num = document.createElement('div');
    num.className = 'pnum';
    num.textContent = `第 ${i + 1} 页 · ${page.name || ''} · ${pagePanels.length} 格`;
    card.appendChild(num);
    if (i === state.activePage) { card.style.outline = '1px solid rgba(217,164,65,.75)'; card.style.outlineOffset = '6px'; }
    frag.appendChild(card);
  });
  host.innerHTML = '';
  host.appendChild(frag);
  $('#canvasLabel').textContent = `${p.pages.length} 页 · ${p.panels.length} 格`;
}

/* ---------------- 步骤 ---------------- */

function setStep(n) {
  state.step = n;
  $$('.step').forEach(b => b.classList.toggle('is-active', Number(b.dataset.step) === n));
  moveStepInk($('#steps'), n - 1);
  $$('.view').forEach(v => v.classList.toggle('is-active', Number(v.dataset.view) === n));
  if (n === 2) { renderChars(); renderPanels(); }
  if (n === 3) updateThumbs();
  if (n === 4) renderPagesEditor();
  if (n >= 2) scheduleRepaint();
}

function updateKeyNotice() {
  const el = $('#keyNotice');
  if (!el) return;
  const hasKey = !!(state.cfg?.key || '').trim() || !!state.cfg?.demo;
  el.hidden = hasKey;
}

/* ---------------- 文稿 ---------------- */

function updateTextMeta() {
  const t = $('#inpText').value;
  const per1k = { lite: 7, normal: 10, dense: 15 }[$('#selDensity').value] || 10;
  $('#textCount').textContent = `${t.replace(/\s/g, '').length} 字`;
  $('#panelEstimate').textContent = `预计 ${Math.max(0, Math.round(t.replace(/\s/g, '').length / 1000 * per1k))} 格`;
}

function renderStyleGrid() {
  const host = $('#styleGrid');
  const cur = state.project?.styleId || 'manga_bw';
  const group = state.styleGroup || 'all';
  const list = STYLES.filter(s => group === 'all' || s.group === group);
  host.innerHTML = '';
  list.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'style-card' + (s.id === cur ? ' is-active' : '');
    b.dataset.style = s.id;
    b.style.animationDelay = (i * 35) + 'ms';
    b.title = `${s.name} · ${s.note}`;
    b.innerHTML = `
      <img src="${s.img}" alt="${s.name} 画风示意" decoding="async" onload="this.classList.add('is-loaded')" />
      <span class="st-en">${s.en}</span>
      <span class="st-label"><b>${s.name}</b><small>${s.note}</small></span>`;
    const img = b.querySelector('img');
    if (img.complete && img.naturalWidth) img.classList.add('is-loaded');
    b.onclick = () => {
      ensureProject().styleId = s.id;
      $$('.style-card', host).forEach(x => x.classList.toggle('is-active', x.dataset.style === s.id));
      persistProject();
      scheduleRepaint();
      if (state.project?.panels?.length) toast(`已切到「${s.name}」，去第 3 步重跑出画就会换笔触`);
      else toast(`画风：${s.name} · ${s.note}`);
    };
    host.appendChild(b);
  });
}

/* ---------------- 拆分镜 ---------------- */

async function doSplit(auto = false) {
  if (state.busy) return;
  const text = $('#inpText').value.trim();
  if (text.length < 20) { toast('至少给一段像样的文字（20 字以上）', 'err'); return; }

  const p = ensureProject();
  p.title = $('#inpTitle').value.trim() || '未命名作品';
  p.sourceType = $('#selSourceType').value;
  p.text = text;
  p.styleId = p.styleId || 'manga_bw';
  p.format = $('#segFormat .is-active')?.dataset.format || 'page';
  p.density = $('#selDensity').value;
  p.lang = $('#selLang').value;

  const cfg = state.cfg;
  const willDemo = demoActive();

  const btn = $('#btnSplit');
  const old = btn.innerHTML;
  btn.disabled = true;
  state.busy = true;
  state.abort = new AbortController();
  btn.innerHTML = '<span class="spin"></span> 正在拆分镜…';
  let done = false;

  try {
    let result;
    if (willDemo) {
      if (!cfg.demo) toast('没检测到密钥，先用演示模式跑一遍流程');
      btn.innerHTML = '<span class="spin"></span> 演示拆镜中…';
      await sleep(350);
      result = demoStoryboard({ text, density: p.density });
    } else {
      const chunks = chunkText(text, { lite: 2200, normal: 1800, dense: 1500 }[p.density] || 1800);
      result = await splitStoryboard({
        cfg, text, style: styleOf(p.styleId), density: p.density,
        characters: [], signal: state.abort.signal,
        onProgress: ({ current, total }) => {
          btn.innerHTML = `<span class="spin"></span> 拆镜中 ${current}/${total} 段…`;
        },
      });
      if (chunks.length > 1) toast(`长文分 ${chunks.length} 段处理，已自动合并`);
    }

    p.characters = result.characters;
    p.assets = { scenes: result.scenes || [], props: result.props || [] };
    p.panels = result.panels;
    p.pages = autoLayout(p.panels, { format: p.format });
    state.imgCache.clear();
    persistProject();
    toast(`拆好了 ${p.panels.length} 格，排成 ${p.pages.length} 页`, 'ok');
    setStep(2);
    done = true;
  } catch (e) {
    console.error(e);
    toast('拆分镜失败：' + friendlyApiError(e.message || e), 'err');
  } finally {
    state.busy = false;
    btn.disabled = false;
    btn.innerHTML = old;
  }

  if (done && auto) {
    setStep(3);
    await generateAll();
    setStep(4);
  }
}

/* ---------------- 角色 ---------------- */

function renderChars() {
  updateAssetBadge();
  const host = $('#chars');
  const p = state.project;
  host.innerHTML = '';
  if (!p || !p.characters.length) {
    host.innerHTML = '<p class="hint tiny" style="text-align:left;">还没有角色卡。拆完分镜后会自动生成，可在下方编辑外观以保证画面一致。</p>';
    return;
  }
  p.characters.forEach(c => {
    const d = document.createElement('div');
    d.className = 'char-card';
    d.innerHTML = `
      <p class="cname">${c.name} <span class="crole">${c.identity || ''}</span>
        ${c.refUrl ? `<img class="cref" src="${c.refUrl}" alt="定妆照" title="已锁定人物定妆照" />` : '<span class="cref-off" title="出第一格时自动生成定妆照">待定妆</span>'}
      </p>
      <textarea data-char="${c.id}" placeholder="外观锚定：性别年龄 / 发型发色 / 瞳色 / 体型 / 服装 / 标志物">${c.appearance || ''}</textarea>`;
    host.appendChild(d);
  });
  host.oninput = (e) => {
    const id = e.target.dataset.char;
    if (!id) return;
    const c = p.characters.find(x => x.id === id);
    if (c) { c.appearance = e.target.value; persistProject(); }
  };
}

/* ---------------- 分镜表 ---------------- */

const TYPE_LABEL = { speech: '对话', thought: '心声', shout: '喊叫', narration: '旁白', sfx: '拟声' };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 演示模式判定：手动开启 / 没有密钥 / 本次会话已自动降级 */
function demoActive() {
  return state.cfg.demo || !state.cfg.key || state.forceDemo;
}

/** 把接口报错翻译成人话 */
function friendlyApiError(msg) {
  const m = String(msg || '');
  if (/401|invalid_api_key|API Key 无效/i.test(m)) return '密钥无效或过期，去「⚙ 接口」核对一下（商城购买的 key 通常是 sk- 开头）';
  if (/404|model|模型/i.test(m)) return '模型名可能不对，点「⚙ 接口 → 拉取模型列表」挑一个你账号能用的\n原始信息：' + m.slice(0, 120);
  if (/403/.test(m)) return '没有这个模型的权限，换一个模型试试\n原始信息：' + m.slice(0, 120);
  if (/429|rate/i.test(m)) return '请求太密集被限流了，把「并发出图数」调到 1 再试';
  if (/Failed to fetch|NetworkError|load failed/i.test(m)) return '请求发不出去：检查网络，或确认接口地址是 https 且允许跨域（本站直连浏览器）';
  return m;
}

function renderPanels() {
  const p = state.project;
  const host = $('#panels');
  const list = p?.panels || [];
  $('#panelCount').textContent = `${list.length} 格 / ${p?.pages?.length || 0} 页`;
  host.innerHTML = '';

  list.forEach((panel, i) => {
    const row = document.createElement('div');
    row.className = 'panel-row';
    row.dataset.id = panel.id;
    const dlg = (panel.dialogue || []).map((d, di) => `
      <div class="dlg-line" data-di="${di}">
        <select data-field="dlgtype" data-di="${di}">
          ${Object.entries(TYPE_LABEL).map(([k, v]) => `<option value="${k}"${d.type === k ? ' selected' : ''}>${v}</option>`).join('')}
        </select>
        <input class="sp" data-field="dlgspeaker" data-di="${di}" value="${esc(d.speaker)}" placeholder="说话人" />
        <input data-field="dlgtext" data-di="${di}" value="${esc(d.text)}" placeholder="台词" />
        <button class="icon-btn" data-act="dlg-del" data-di="${di}" title="删除这句">×</button>
      </div>`).join('');

    row.innerHTML = `
      <div class="idx">${panel.index}<i>${panel.shot || ''}</i></div>
      <div class="panel-main">
        <div class="panel-top">
          <select data-field="shot" style="font-size:11.5px;padding:2px 18px 2px 6px;">
            ${['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写'].map(s => `<option value="${s}"${panel.shot === s ? ' selected' : ''}>${s}</option>`).join('')}
          </select>
          <select data-field="beat" title="情节分型：决定宫格匹配" style="font-size:11px;padding:2px 18px 2px 6px;">
            ${BEATS.map(b => `<option value="${b.id}"${(panel.beat || 'emotion') === b.id ? ' selected' : ''}>${b.name}</option>`).join('')}
          </select>
          <span class="tagchiplike imp">重要度 ${panel.importance}</span>
          <span class="tagchiplike">${panel.scene || '未标场景'}</span>
          ${(panel.stage || []).length ? `<span class="tagchiplike stage-chip" title="画面站位，出图按这个定左右">站位 ${(panel.stage || []).map(x => `${x.name}·${x.side}`).join(' ')}</span>` : ''}
          <div class="panel-acts">
            <button class="icon-btn" data-act="regen" title="重画这一格">↻</button>
            <button class="icon-btn" data-act="up" title="上移">↑</button>
            <button class="icon-btn" data-act="down" title="下移">↓</button>
            <button class="icon-btn" data-act="del" title="删除">×</button>
          </div>
        </div>
        <textarea class="act" data-field="action" rows="2" placeholder="画面描述">${panel.action || ''}</textarea>
        <div class="dlg">${dlg}</div>
        <button class="link-doodle" data-act="dlg-add" style="margin-left:0;align-self:flex-start;">＋ 台词</button>
      </div>`;
    host.appendChild(row);
  });

  if (!list.length) {
    host.innerHTML = '<p class="hint">还没有分镜。回第 1 步拆分镜，或点上方「＋ 加一格」手搓。';
  }
}

function bindPanelEvents() {
  const host = $('#panels');
  const p = state.project;

  host.addEventListener('input', (e) => {
    const row = e.target.closest('.panel-row'); if (!row) return;
    const panel = p.panels.find(x => x.id === row.dataset.id); if (!panel) return;
    const field = e.target.dataset.field;
    const di = Number(e.target.dataset.di);
    if (field === 'action') { panel.action = e.target.value; persistProject(); }
    if (field === 'dlgspeaker' && panel.dialogue?.[di]) { panel.dialogue[di].speaker = e.target.value; persistProject(); }
    if (field === 'dlgtext' && panel.dialogue?.[di]) {
      panel.dialogue[di].text = e.target.value; persistProject(); scheduleRepaint();
    }
  });

  host.addEventListener('change', (e) => {
    const row = e.target.closest('.panel-row'); if (!row) return;
    const panel = p.panels.find(x => x.id === row.dataset.id); if (!panel) return;
    const field = e.target.dataset.field;
    const di = Number(e.target.dataset.di);
    if (field === 'shot') {
      panel.shot = e.target.value;
      row.querySelector('.idx i').textContent = panel.shot;
      persistProject(); scheduleRepaint();
    }
    if (field === 'beat') {
      panel.beat = e.target.value;
      p.pages = autoLayout(p.panels, { format: p.format });
      persistProject(); scheduleRepaint();
      if (state.step === 4) renderPagesEditor();
    }
    if (field === 'dlgtype' && panel.dialogue[di]) {
      panel.dialogue[di].type = e.target.value; persistProject(); scheduleRepaint();
    }
  });

  host.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn) return;
    const row = btn.closest('.panel-row');
    const panel = row && p.panels.find(x => x.id === row.dataset.id);
    if (!panel) return;
    const act = btn.dataset.act;
    const di = Number(btn.dataset.di);

    if (act === 'up' || act === 'down') {
      const i = p.panels.indexOf(panel);
      const j = act === 'up' ? i - 1 : i + 1;
      if (j < 0 || j >= p.panels.length) return;
      [p.panels[i], p.panels[j]] = [p.panels[j], p.panels[i]];
      p.panels.forEach((x, k) => x.index = k + 1);
      p.pages = autoLayout(p.panels, { format: p.format });
      renderPanels(); persistProject(); scheduleRepaint();
    }
    if (act === 'del') {
      delImage(panel.id);
      p.panels = p.panels.filter(x => x.id !== panel.id);
      p.panels.forEach((x, k) => x.index = k + 1);
      p.pages = autoLayout(p.panels, { format: p.format });
      renderPanels(); persistProject(); scheduleRepaint();
    }
    if (act === 'dlg-add') {
      if (!panel.dialogue) panel.dialogue = [];
      if (panel.dialogue.length >= 3) { toast('一格最多 3 条台词'); return; }
      panel.dialogue.push({ type: 'speech', speaker: p.characters[0]?.name || '旁白', text: '新台词' });
      renderPanels(); persistProject(); scheduleRepaint();
    }
    if (act === 'dlg-del') {
      panel.dialogue.splice(di, 1);
      renderPanels(); persistProject(); scheduleRepaint();
    }
    if (act === 'regen') {
      generateOne(panel.id, true);
    }
  });
}

/* ---------------- 出画 ---------------- */

function findCellOf(panelId) {
  const p = state.project;
  for (let i = 0; i < p.pages.length; i++) {
    const page = p.pages[i];
    const idx = page.panelIds.indexOf(panelId);
    if (idx >= 0) return { page, index: i, cell: page.cells[idx] };
  }
  return null;
}

const ANGLE_DIR = {
  '平视': '平视机位，与人物眼睛同高，稳定克制',
  '俯拍': '俯拍高机位，从上方压下来，人物显得小、空间显得空',
  '仰拍': '仰拍低机位，人物显得高大有压迫感，天际线从身后升起',
  '过肩': '过肩镜头，前景留另一个人的肩背轮廓（虚焦），视线越肩看过去',
  '荷兰角': '荷兰角倾斜构图，地平线歪斜，制造不安与失衡',
  '主观视角': '第一人称主观视角，像角色亲眼看到的一样，手或前景物件可入画',
};
const FRAMING_DIR = {
  '建立环境': '建立镜头：环境占大面积，人物小比例出现，先交代空间关系',
  '人物关系': '双人关系镜头：两人同框前后错开，视线相接，体量相当',
  '单人推进': '单人推进：主体居中偏一侧，动作进行中，背景简化',
  '情绪特写': '情绪特写：脸占画面一半以上，眼神是绝对焦点，背景压暗',
  '物件特写': '物件特写：只拍关键道具，浅景深，材质纹理清楚',
  '反应镜头': '反应镜头：拍听者的表情与身体反应，不给他看镜头',
};

const BEAT_DIRECTION = {
  dialogue: '两人（或一人一景）对谈的瞬间，视线交汇，脸部表情是重点，背景适度虚化',
  action: '动作的爆发瞬间，肢体张力夸张，衣摆头发有动态，画面有速度感与冲击力',
  scene: '空镜或环境优先，强化空间纵深与氛围，人物可小比例出现在画面里',
  emotion: '情绪特写，眼神与微表情是核心，光线打在脸上，背景简化',
  turn: '剧情反转的一刻，构图要有戏剧张力，强对比光影，大面积明暗分割',
};

function buildImagePrompt(panel, aspect = 1, { charRef = false, assetLegend = '' } = {}) {
  const p = state.project;
  const style = styleOf(p.styleId);
  const speakers = new Set((panel.dialogue || []).map(d => d.speaker));
  const focus = p.characters.filter(c => speakers.has(c.name));
  const rest = p.characters.filter(c => !speakers.has(c.name)).slice(0, 2);
  const cast = [...focus, ...rest].slice(0, 3)
    .map(c => `${c.name}${c.identity ? `（${c.identity}）` : ''}：${c.appearance || '外观按剧情常规处理'}`);

  const shape = aspect > 1.35 ? '横长画幅，左右留出环境' : aspect < 0.72 ? '竖长画幅，上下留出空间' : '近方形画幅，主体居中偏上';
  const beat = BEAT_DIRECTION[panel.beat] || BEAT_DIRECTION.emotion;

  // 站位：左边的人在左三分之一，右边的人在右三分之一，两人视线相对，不许对调
  const stageLine = (panel.stage || []).filter(x => x.name).map((x) => {
    const pos = x.side === 'L' ? '画面左侧三分之一' : x.side === 'R' ? '画面右侧三分之一' : '画面正中';
    return `${x.name}站在${pos}`;
  }).join('；');
  const facing = (panel.stage || []).length >= 2
    ? '；两人面对面、视线相交，左边的人朝右看，右边的人朝左看'
    : '';

  return [
    style.prefix,
    `【镜头】${panel.shot || '中景'}，单幅完整画面，${shape}`,
    panel.angle ? `【机位】${ANGLE_DIR[panel.angle] || panel.angle}` : '',
    panel.framing ? `【取景】${FRAMING_DIR[panel.framing] || panel.framing}` : '',
    panel.scene ? `【场景】${panel.scene}` : '',
    panel.action ? `【画面】${panel.action}` : '',
    `【表演】${beat}`,
    stageLine ? `【站位，不可对调】${stageLine}${facing}。左右关系与上一格保持一致，不得越轴` : '',
    cast.length ? `【人物设定，必须与描述严格一致】${cast.join('；')}` : '',
    '【人物一致性】同一角色在其他格子出现时必须是同一张脸：发型、发色、瞳色、体型、服装、辨识标记全部照抄【人物设定】，不许重新设计、不许换装、不许换脸',
    '【构图】主体清晰，前中后景分层，光影方向统一，画面有电影分镜的呼吸感；背景必须画满到画幅四边，不留空白纸面；下方或角落留一点干净区域，方便后期放气泡',
    assetLegend ? `【参考图】${assetLegend}` : '',
    assetLegend ? '【构图改写，优先于参考图】参考图只用来认人和认物：景别、机位高度、人物朝向、前中后景层次、光影方向必须按【镜头】【画面】重新安排；相邻格之间构图必须有变化，禁止把参考图的构图、站位、道具位置原样搬过来；参考图如果与本格场景相似，也要换一个角度重画' : '',
    charRef ? '【参考图用法】参考图里的白底人物只用来锁长相、发型、服装，是角色设定图；背景、场景、机位、构图、动作必须完全按本格描述重新画，禁止沿用参考图的白底或背景' : '',
    '【与相邻格的差异】这一格的机位角度与取景方式必须和前后格明显不同：不许每格都用同高的双人全景，不许所有格都拍胸口以上，景别要远近交替',
    '【禁止】画面内任何文字、对白气泡、边框、分格线、水印、签名；禁止左右站位对调、禁止越轴、禁止同一人出现两次、禁止多余的路人',
  ].filter(Boolean).join('\n');
}

/**
 * 角色定妆照：每个角色只出一次，之后每格都拿它当参考图，把脸锁住。
 * 这是跨格一致性最可靠的一招——文字写死了模型也可能漂，给张脸就不会。
 */
async function ensureCharRef(char, style) {
  if (!char) return '';
  if (char.refUrl) return char.refUrl;
  if (char.refBusy) return '';
  char.refBusy = true;
  try {
    const prompt = [
      style.prefix,
      '【用途】角色定妆照，正面半身像，纯白背景，五官完整清晰，柔和平光，表情平静，看不到手',
      `【人物设定，必须严格照画】${char.name}${char.identity ? `（${char.identity}）` : ''}：${char.appearance || '外观按剧情常规'}`,
      '【禁止】正文文字、水印、多人、全身、背影、遮挡脸部、夸张表情、复杂背景、分屏',
    ].join('\n');
    const res = await genImage(state.cfg, {
      prompt, negative: style.negative, size: '1024x1024', asUrl: true, signal: state.abort?.signal,
    });
    if (res.url) {
      char.refUrl = res.url;
      persistProject();
      return char.refUrl;
    }
    return '';
  } catch (e) {
    console.warn('定妆照失败', char.name, e.message);
    return '';
  } finally {
    char.refBusy = false;
  }
}


/** 定位用的小图：等比缩到 720 宽，压掉体积，接口更快更稳 */
async function smallForLocate(dataUrl, max = 720) {
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = dataUrl; });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    if (scale >= 1) return dataUrl;
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.width * scale);
    cv.height = Math.round(img.height * scale);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return cv.toDataURL('image/jpeg', 0.82);
  } catch { return dataUrl; }
}

async function generateOne(panelId, manual = false) {
  const p = state.project;
  const panel = p.panels.find(x => x.id === panelId);
  if (!panel) return;
  if (manual && state.busy) { toast('正在批量出画，先停一下'); return; }

  panel.status = 'running';
  updateThumb(panel);
  scheduleRepaint();

  const cfg = state.cfg;
  try {
    if (demoActive()) {
      await sleep(260 + Math.random() * 220);
      panel.img = makeDemoImage(panel, { bw: styleOf(p.styleId).bw });
    } else {
      if (!cfg.imageModel) throw new Error('还没选图像模型：去「⚙ 接口」点「拉取模型列表」挑一个');
      const spot = findCellOf(panel.id);
      const aspect = spot ? cellAspect(spot.cell, spot.page.ratio) : 1;
      const size = pickSize(aspect, cfg.sizeMode);
      const style = styleOf(p.styleId);
      // 参考图优先级：手动指定 URL > 资产拼图（人物+场景+道具） > 上一格 > 单人定妆照
      let ref = '';
      let legend = '';
      if (cfg.refMode === 'url' && cfg.refUrl) {
        ref = cfg.refUrl.trim();
      } else {
        // 资产参考图：把这一格用到的人物/场景/道具拼成一张，喂给图生图
        try {
          const sheet = await buildAssetSheet(panel);
          if (sheet.url) { ref = sheet.url; legend = sheet.legend; }
        } catch (e) { console.warn('资产拼图失败', e.message); }
        if (!ref && cfg.refMode === 'prev') {
          const prev = [...p.panels].reverse().find(x => x.index < panel.index && (x.remoteUrl || x.refUrl));
          ref = prev?.remoteUrl || prev?.refUrl || '';
        }
        if (!ref && cfg.lockChars) {
          const lead = (panel.stage || [])
            .map(s => p.characters.find(c => c.name === s.name))
            .find(Boolean);
          if (lead) {
            try { ref = await ensureCharRef(lead, style); } catch { ref = ''; }
          }
        }
      }
      const usingCharRef = !!(ref && !legend);
      const res = await genImage(cfg, {
        prompt: buildImagePrompt(panel, aspect, { charRef: usingCharRef, assetLegend: legend }),
        negative: style.negative,
        size,
        signal: state.abort?.signal,
        image: ref,
      });
      let dataUrl = res.b64 || '';
      if (!dataUrl) dataUrl = await imageToDataURL(res.url, { proxy: cfg.proxy });
      if (!dataUrl || dataUrl.length < 100) throw new Error('图片数据异常（可能是图床禁止跨域，换 base64 返回的模型）');
      dataUrl = await shrinkDataURL(dataUrl);
      panel.img = dataUrl;
      panel.remoteUrl = res.url || '';
      panel.hasImg = true;
      await putImage(panel.id, dataUrl);
      // 看一次图，把每个人的头在哪记下来——气泡尾巴要按真实位置指过去
      if (panel.stage?.length) {
        const names = panel.stage.map(x => x.name);
        const small = await smallForLocate(dataUrl);
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const got = await locateFaces(cfg, small, names, { signal: state.abort?.signal });
            if (got && Object.keys(got).length) { panel.faces = got; break; }
          } catch (e) {
            console.warn('定位失败，重试', panel.index, attempt, e.message);
          }
          panel.faces = panel.faces || {};
          await sleep(400);
        }
      }
    }
    panel.status = 'done';
    panel.error = '';
  } catch (e) {
    if (e.name === 'AbortError') { panel.status = 'idle'; }
    else {
      panel.status = 'fail';
      panel.error = e.message || String(e);
      console.warn('出画失败', panel.index, e);
    }  }
  updateThumb(panel);
  persistProject();
  scheduleRepaint();
}

async function generateAll(ids) {
  if (state.busy) return;
  const p = state.project;
  const targets = ids || p.panels.map(x => x.id);
  if (!targets.length) { toast('没有要画的格子'); return; }

  state.busy = true;
  state.abort = new AbortController();
  const cfg = state.cfg;
  const conc = clamp(Number(cfg.concurrency) || 2, 1, 4);
  let done = 0, fail = 0;
  const total = targets.length;
  const fill = $('#genFill'), st = $('#genStatus'), ct = $('#genCount');
  st.textContent = '出画中…';
  $('#genNote').textContent = cfg.demo ? '演示模式：本地占位线稿，不消耗额度' : '';

  const queue = [...targets];
  const worker = async () => {
    while (queue.length && !state.abort.signal.aborted) {
      const id = queue.shift();
      await generateOne(id);
      const panel = p.panels.find(x => x.id === id);
      panel?.status === 'done' ? done++ : fail++;
      const pct = Math.round((done + fail) / total * 100);
      fill.style.width = pct + '%';
      ct.textContent = `${done + fail} / ${total}`;
      if (fail) $('#genNote').textContent = `${fail} 格失败（点缩略图上的「重画」）`;
    }
  };

  try {
    await Promise.all(Array.from({ length: conc }, worker));
  } finally {
    const aborted = state.abort?.signal.aborted;
    state.busy = false;
    st.textContent = aborted ? '已停止' : (fail ? `完成，${fail} 格失败` : '全部完成');
    if (!aborted) fill.style.width = '100%';
    updateThumbs();
    persistProject();
    if (!fail && !aborted) toast(`画完了 ${done} 格`, 'ok');
    if (fail && !aborted) {
      const bad = p.panels.find(x => x.status === 'fail');
      const msg = friendlyApiError(bad?.error || '');
      $('#genNote').textContent = msg.split('\n')[0];
      toast(msg, 'err');
    }
  }
}

function updateThumb(panel) {
  const el = state.thumbs.get(panel.id);
  if (!el) return;
  el.className = 'thumb ' + panel.status;
  el.dataset.open = panel.img ? panel.id : '';
  const stTxt = { done: '已出', running: '画着', fail: '失败', idle: '待画' }[panel.status] || '待画';
  el.innerHTML = `<span class="tno">${panel.index}</span>` +
    (panel.img ? '' : `<span class="tst">${stTxt}</span>`) +
    (panel.img ? `<img src="${panel.img}" alt="第${panel.index}格" /><button class="re" data-regen="${panel.id}">重画</button>` : '') +
    (panel.status === 'fail' ? `<button class="re" data-regen="${panel.id}">重试</button>` : '');
}

function updateThumbs() {
  const host = $('#thumbs');
  const p = state.project;
  if (!p) return;
  state.thumbs.clear();
  host.innerHTML = '';
  p.panels.forEach(panel => {
    const d = document.createElement('div');
    d.className = 'thumb ' + (panel.status || 'idle');
    host.appendChild(d);
    state.thumbs.set(panel.id, d);
    updateThumb(panel);
  });
  refreshLibBadge();
  syncGenMeta();
  if (!$('#library').hidden) renderLibrary();
}

function syncGenMeta() {
  const list = state.project?.panels || [];
  if (!list.length || state.busy) return;
  const done = list.filter(x => x.img).length;
  const fail = list.filter(x => x.status === 'fail').length;
  $('#genCount').textContent = `${done} / ${list.length}`;
  $('#genStatus').textContent = fail ? `${fail} 格失败，可点缩略图重试` : done === list.length ? '全部画好，可以去排版了' : done ? '画了一部分，可继续' : '待开始';
  $('#genFill').style.width = Math.round(done / list.length * 100) + '%';
}



/* ---------------- 资产库：人物 / 场景 / 道具 ---------------- */

const ASSET_KINDS = [
  { key: 'characters', label: '人物', hint: '脸、发型、服装的锚点，一个角色一张，优先补' },
  { key: 'scenes', label: '场景', hint: '同一个地点只留一张：建筑材质、陈设、光线方向' },
  { key: 'props', label: '道具', hint: '剧情关键物件，材质与颜色不能每格换' },
];

function ensureAssetStore(p) {
  if (!p) return null;
  if (!p.assets || typeof p.assets !== 'object') p.assets = { scenes: [], props: [] };
  if (!Array.isArray(p.assets.scenes)) p.assets.scenes = [];
  if (!Array.isArray(p.assets.props)) p.assets.props = [];
  if (!Array.isArray(p.characters)) p.characters = [];
  return p;
}

function assetList(kind) {
  const p = ensureAssetStore(state.project);
  if (!p) return [];
  return kind === 'characters' ? p.characters : p.assets[kind];
}
const assetSrc = (it) => it?.img || it?.refUrl || '';
const assetReady = (it) => !!assetSrc(it);

function updateAssetBadge() {
  let have = 0, all = 0;
  ASSET_KINDS.forEach(k => assetList(k.key).forEach((it) => { all++; if (assetReady(it)) have++; }));
  const b = $('#assetBadge');
  if (b) b.textContent = `${have}/${all}`;
}

async function hydrateAssets() {
  const p = ensureAssetStore(state.project);
  if (!p) return;
  let hit = 0;
  for (const k of ASSET_KINDS) {
    for (const it of assetList(k.key)) {
      if (!it.img && it.imgKey) {
        const d = await getImage(it.imgKey);
        if (typeof d === 'string' && d.startsWith('data:')) { it.img = d; hit++; }
      }
    }
  }
  updateAssetBadge();
  if (hit && $('#assetLib') && !$('#assetLib').hidden) renderAssets();
}

function renderAssets() {
  const p = ensureAssetStore(state.project);
  const body = $('#assetBody');
  const empty = $('#assetEmpty');
  if (!body) return;
  const any = ASSET_KINDS.some(k => assetList(k.key).length);
  empty.hidden = !!any;
  body.innerHTML = '';
  if (!any) { $('#assetStats').innerHTML = ''; return; }

  const cnt = (k) => assetList(k).length;
  const done = ASSET_KINDS.reduce((n, k) => n + assetList(k.key).filter(assetReady).length, 0);
  const all = ASSET_KINDS.reduce((n, k) => n + cnt(k.key), 0);
  $('#assetStats').innerHTML = `
    <div><b>${done}</b><span>已就绪</span></div>
    <div><b>${all - done}</b><span>待补</span></div>
    <div><b>${cnt('characters')}·${cnt('scenes')}·${cnt('props')}</b><span>人·景·物</span></div>`;

  ASSET_KINDS.forEach((k) => {
    const items = assetList(k.key);
    if (!items.length) return;
    const sec = document.createElement('section');
    sec.className = 'asset-sec';
    sec.innerHTML = `<h3>${k.label} <small>${k.hint}</small>
      <button class="btn btn-small btn-ghost asset-sec-add" data-add="${k.key}">＋ 添加</button></h3>
      <div class="asset-grid"></div>`;
    const grid = sec.querySelector('.asset-grid');
    items.forEach((it) => {
      const src = assetSrc(it);
      const st = it._st || (src ? 'done' : 'idle');
      const stText = { running: '画中…', fail: '失败', done: '', idle: '' }[st] || '';
      const card = document.createElement('div');
      card.className = 'asset-card';
      card.dataset.kind = k.key;
      card.dataset.aid = it.id;
      card.innerHTML = `
        <div class="asset-thumb${st === 'running' ? ' is-busy' : ''}">
          ${src ? `<img src="${src}" alt="" />` : '<span class="ph">暂无参考图</span>'}
          <span class="tagline">${k.label}</span>
          ${stText ? `<span class="asset-state ${st}">${stText}</span>` : ''}
        </div>
        <input class="asset-name" value="${esc(it.name)}" spellcheck="false" placeholder="名称" />
        <textarea class="asset-desc" placeholder="设定：材质 / 颜色 / 版型 / 光线">${esc(it.desc || it.appearance || '')}</textarea>
        <div class="asset-acts">
          <button class="btn btn-small" data-act="gen" ${st === 'running' ? 'disabled' : ''}>${src ? '重生成' : '生成'}</button>
          <button class="btn btn-small btn-ghost" data-act="up">上传</button>
          <button class="btn btn-small btn-ghost" data-act="del">清图</button>
        </div>`;
      grid.appendChild(card);
    });
    body.appendChild(sec);
  });
  updateAssetBadge();
}

function assetOf(kind, id) { return assetList(kind).find(x => x.id === id); }

function assetPrompt(kind, it, style) {
  const d = (it.desc || it.appearance || '').trim() || '按剧情常规处理';
  if (kind === 'characters') {
    return [
      style.prefix,
      '【用途】角色设定图，正面半身像，纯白背景，五官完整清晰，柔和平光，表情平静，看不到手',
      `【人物设定，必须严格照画】${it.name}${it.identity ? `（${it.identity}）` : ''}：${d}`,
      '【禁止】文字、水印、多人、全身、背影、遮挡脸部、夸张表情、复杂背景、分屏',
    ].join('\n');
  }
  if (kind === 'scenes') {
    return [
      style.prefix,
      '【用途】场景设定图，环境空镜，画面里没有任何人',
      `【场景设定，必须严格照画】${it.name}：${d}`,
      '【构图】广角，一点透视往里收，前中后景分层明确，光线方向固定，色调统一，画面铺满不留白',
      '【禁止】人物、文字、水印、分屏、多视角拼贴、卡通简笔',
    ].join('\n');
  }
  return [
    style.prefix,
    '【用途】道具设定图，单个物件，浅灰无缝背景，柔和影棚光，正面偏四分之三视角，质感与尺寸感清楚',
    `【道具设定，必须严格照画】${it.name}：${d}`,
    '【禁止】人物、手、文字、水印、多个物件、分屏、复杂背景',
  ].join('\n');
}

function demoAssetImage(it, kind) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, 512, 512);
  g.addColorStop(0, '#f6efe0'); g.addColorStop(1, '#e2d5c0');
  c.fillStyle = g; c.fillRect(0, 0, 512, 512);
  c.fillStyle = 'rgba(38,32,27,.14)';
  for (let i = 0; i < 12; i++) c.fillRect(0, i * 44, 512, 1);
  c.fillStyle = '#3a332c';
  c.textAlign = 'center';
  c.font = '600 34px sans-serif';
  c.fillText(it.name.slice(0, 10), 256, 240);
  c.font = '20px sans-serif';
  c.fillStyle = 'rgba(58,51,44,.6)';
  c.fillText(`占位·${kind === 'characters' ? '人物' : kind === 'scenes' ? '场景' : '道具'}`, 256, 285);
  return cv.toDataURL('image/jpeg', 0.88);
}

async function genAssetImage(kind, id, btn) {
  const p = ensureAssetStore(state.project);
  const it = assetOf(kind, id);
  if (!it) return;
  if (it._busy) return;
  const demo = demoActive();
  if (!demo && !state.cfg.imageModel) {
    toast('还没选图像模型：去「⚙ 接口」拉取模型列表里挑一个，或打开演示模式先看流程', 'err');
    return;
  }
  const style = styleOf(p.styleId);
  it._busy = true; it._st = 'running';
  renderAssets();
  try {
    if (demo) {
      await sleep(420);
      const d = demoAssetImage(it, kind);
      it.img = d; it.imgKey = `asset:${it.id}`;
      await putImage(it.imgKey, d);
      it._st = 'done';
      persistProject();
      renderAssets();
      return true;
    }
    const res = await genImage(state.cfg, {
      prompt: assetPrompt(kind, it, style),
      negative: style.negative,
      size: '1024x1024',
      asUrl: false,
      signal: state.abort?.signal,
    });
    let d = res.b64 || '';
    if (!d && res.url) d = await imageToDataURL(res.url, { proxy: state.cfg.proxy });
    if (!d) throw new Error('没拿到图');
    d = await shrinkDataURL(d, 900, 0.9);
    it.img = d;
    it.imgKey = `asset:${it.id}`;
    await putImage(it.imgKey, d);
    delete it.refUrl;
    it._st = 'done';
    persistProject();
    renderAssets();
    return true;
  } catch (e) {
    it._st = 'fail';
    it._err = friendlyApiError(e.message || String(e));
    renderAssets();
    console.warn('资产生成失败', it.name, e.message);
    return false;
  } finally {
    it._busy = false;
  }
}

function readFileAsDataURL(file) {
  return new Promise((ok, no) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result));
    fr.onerror = () => no(new Error('读不到这个文件'));
    fr.readAsDataURL(file);
  });
}

async function uploadAssetImage(kind, id, file) {
  try {
    const raw = await readFileAsDataURL(file);
    const small = await shrinkDataURL(raw, 900, 0.9);
    const it = assetOf(kind, id);
    if (!it) return;
    it.img = small;
    it.imgKey = `asset:${it.id}`;
    await putImage(it.imgKey, small);
    delete it.refUrl;
    persistProject();
    renderAssets();
    toast(`已换上「${it.name}」的参考图`, 'ok');
  } catch (e) { toast('上传失败：' + e.message, 'err'); }
}

const _imgCache = new Map();
function loadImg(src) {
  if (_imgCache.has(src)) return Promise.resolve(_imgCache.get(src));
  return new Promise((ok) => {
    const im = new Image();
    im.onload = () => { _imgCache.set(src, im); ok(im); };
    im.onerror = () => ok(null);
    im.src = src;
  });
}

/**
 * 把这一格用到的资产拼成一张参考图：人物在前、场景居中、道具在后。
 * 单张图喂给图生图，比纯文字描述更能锁住脸和道具。
 */
async function buildAssetSheet(panel) {
  const p = ensureAssetStore(state.project);
  if (!p) return { url: '', legend: '' };
  const picked = [];
  (panel.stage || []).forEach((st) => {
    const c = (p.characters || []).find(x => x.name === st.name);
    if (c && assetReady(c)) picked.push({ kind: '人物', it: c });
  });
  if (picked.length > 2) picked.length = 2;              // 参考图别太挤，主角优先
  const sceneName = panel.sceneAsset || '';
  const scene = (p.assets.scenes || []).find(x => x.name === sceneName)
    || (p.assets.scenes || []).find(x => sceneName && x.name.includes(sceneName))
    || (p.assets.scenes || []).find(x => panel.scene && panel.scene.includes(x.name));
  if (scene && assetReady(scene)) picked.push({ kind: '场景', it: scene });
  (panel.props || []).forEach((n) => {
    const pr = (p.assets.props || []).find(x => x.name === n);
    if (pr && assetReady(pr)) picked.push({ kind: '道具', it: pr });
  });
  const list = picked.slice(0, 4);
  if (!list.length) return { url: '', legend: '' };

  const TILE = 384, PAD = 8;
  const cv = document.createElement('canvas');
  cv.width = TILE * list.length + PAD * (list.length + 1);
  cv.height = TILE + PAD * 2;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#f7f1e6';
  ctx.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < list.length; i++) {
    const im = await loadImg(assetSrc(list[i].it));
    if (!im) continue;
    const x = PAD + i * (TILE + PAD), y = PAD;
    const s = Math.max(TILE / im.width, TILE / im.height);
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, TILE, TILE); ctx.clip();
    ctx.drawImage(im, x + (TILE - im.width * s) / 2, y + (TILE - im.height * s) / 2, im.width * s, im.height * s);
    ctx.restore();
    ctx.strokeStyle = 'rgba(38,32,27,.22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + .5, y + .5, TILE - 1, TILE - 1);
  }
  const legend = `参考图从左到右依次是：${list.map((x, i) => `第${i + 1}块=《${x.kind}｜${x.it.name}》`).join('，')}。只借鉴它们的长相、发型、服装、材质、陈设与颜色；背景、机位、构图、动作一律按本格描述重画，禁止照搬参考图的排版、白底与边框。`;
  return { url: cv.toDataURL('image/jpeg', 0.86), legend };
}

function openAssets() {
  ensureAssetStore(state.project);
  renderAssets();
  $('#assetLib').hidden = false;
  hydrateAssets();
}
function closeAssets() { $('#assetLib').hidden = true; }

/* ---------------- 画面库 ---------------- */

const STATUS_TEXT = { idle: '待画', running: '画着…', fail: '失败' };

function dataUrlToU8(dataUrl) {
  const base64 = String(dataUrl).split(',')[1] || '';
  const bin = atob(base64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

function refreshLibBadge() {
  const n = (state.project?.panels || []).filter(x => x.img).length;
  const el = $('#libBadge');
  if (el) el.textContent = n;
}

function libStats() {
  const p = state.project;
  const list = p?.panels || [];
  return {
    total: list.length,
    done: list.filter(x => x.img).length,
    fail: list.filter(x => x.status === 'fail').length,
    pages: p?.pages?.length || 0,
  };
}

function renderLibrary() {
  const p = state.project;
  const host = $('#libGrid');
  const empty = $('#libEmpty');
  if (!host) return;
  const list = (p?.panels || []).slice().sort((a, b) => a.index - b.index);
  const st = libStats();

  $('#libStats').innerHTML = `
    <div><b>${st.done}</b><span>已出画</span></div>
    <div><b>${st.total}</b><span>总分镜</span></div>
    <div><b>${st.pages}</b><span>成页</span></div>
    <div><b>${st.fail}</b><span>失败</span></div>`;

  const filter = state.libFilter;
  const shown = list.filter(x => {
    if (filter === 'done') return !!x.img;
    if (filter === 'fail') return x.status === 'fail';
    if (filter === 'idle') return !x.img && x.status !== 'fail';
    return true;
  });

  host.innerHTML = '';
  empty.hidden = !!list.length;
  empty.innerHTML = `<p>资产库还是空的。<br />先去第 3 步把画面跑出来。</p>`;

  shown.forEach((panel, i) => {
    const d = document.createElement('div');
    d.className = 'lib-item';
    d.dataset.lib = panel.id;
    d.style.animationDelay = Math.min(i * 26, 420) + 'ms';
    if (panel.img) {
      d.innerHTML = `<img src="${panel.img}" alt="第${panel.index}格" loading="lazy" />
        <div class="lib-cap"><span><b>#${panel.index}</b> ${esc(panel.shot || '')}</span><em>${esc((panel.beat && (BEATS.find(b => b.id === panel.beat)?.name || '')) || '')}</em></div>`;
    } else {
      d.innerHTML = `<div class="lib-ph"><b>#${panel.index}</b><span>${STATUS_TEXT[panel.status] || '待画'}</span></div>`;
      d.classList.add('is-ph');
    }
    host.appendChild(d);
  });
}

function openLibrary() {
  $('#library').hidden = false;
  state.libFilter = 'all';
  $$('#libFilter .seg-btn').forEach(b => b.classList.toggle('is-active', b.dataset.filter === 'all'));
  renderLibrary();
}
function closeLibrary() { $('#library').hidden = true; }

function openLightbox(panelId) {
  const p = state.project;
  const panel = p?.panels.find(x => x.id === panelId);
  if (!panel) return;
  state.libItem = panelId;
  const img = $('#lbImg');
  if (panel.img) { img.src = panel.img; img.style.display = 'block'; }
  else { img.removeAttribute('src'); img.style.display = 'none'; }
  $('#lbTitle').textContent = `第 ${panel.index} 格 · ${panel.shot || '中景'}`;
  const beat = BEATS.find(b => b.id === panel.beat)?.name || '未标注';
  const lines = [
    `情节分型：${beat}　重要度：${panel.importance || 3}`,
    panel.scene ? `场景：${panel.scene}` : '',
    panel.action ? `画面：${panel.action}` : '',
    (panel.dialogue || []).length ? `台词：${panel.dialogue.map(d => `${d.speaker}「${d.text}」`).join(' / ')}` : '',
    panel.error ? `上次失败：${panel.error.slice(0, 80)}` : '',
  ].filter(Boolean);
  $('#lbMeta').textContent = lines.join('\n');
  $('#lightbox').hidden = false;
}
function closeLightbox() { $('#lightbox').hidden = true; state.libItem = null; }

async function downloadPanelImage(panelId) {
  const p = state.project;
  const panel = p?.panels.find(x => x.id === panelId);
  if (!panel?.img) { toast('这一格还没画', 'err'); return; }
  try {
    const blob = await (await fetch(panel.img)).blob();
    download(blob, `${safeName(p.title)}_第${String(panel.index).padStart(2, '0')}格.png`);
  } catch { toast('下载失败，试试右键保存', 'err'); }
}

async function exportLibraryZip() {
  const p = state.project;
  const list = (p?.panels || []).filter(x => x.img);
  if (!list.length) { toast('还没有出过的画', 'err'); return; }
  const btn = $('#btnLibZip');
  const old = btn.innerHTML;
  btn.disabled = true;
  try {
    const files = [];
    for (let i = 0; i < list.length; i++) {
      btn.innerHTML = `<span class="spin"></span> ${i + 1}/${list.length}`;
      files.push({ name: `${safeName(p.title)}_原图/第${String(list[i].index).padStart(2, '0')}格.png`, data: dataUrlToU8(list[i].img) });
    }
    const csv = new Blob([sheetToCSV(p)], { type: 'text/csv;charset=utf-8' });
    files.push({ name: `${safeName(p.title)}_原图/分镜表.csv`, data: new Uint8Array(await csv.arrayBuffer()) });
    download(makeZip(files), `${safeName(p.title)}_资产库原图.zip`);
    toast(`导出了 ${list.length} 张原图`, 'ok');
  } catch (e) {
    toast('导出失败：' + e.message, 'err');
  } finally {
    btn.disabled = false; btn.innerHTML = old;
  }
}

/* ---------------- 页编辑器 ---------------- */

function renderPagesEditor() {
  const host = $('#pagesEditor');
  const p = state.project;
  if (!p || !p.pages.length) {
    host.innerHTML = '<p class="hint">还没有成页。先拆分镜。</p>';
    return;
  }
  host.innerHTML = '';
  p.pages.forEach((page, i) => {
    const n = page.panelIds.length;
    const cands = p.format === 'webtoon' ? [] : candidatesFor(n);
    const row = document.createElement('div');
    row.className = 'page-item';
    row.innerHTML = `
      <div class="pt">第 ${i + 1} 页 · ${n} 格<small>${page.name || ''}${i === state.activePage ? ' · 当前页' : ''}</small></div>
      ${cands.length > 1
        ? `<select data-page="${i}">${cands.map(t => `<option value="${t.id}"${t.id === page.id ? ' selected' : ''}>${t.name}</option>`).join('')}</select>`
        : `<span class="tagchiplike">${page.name || ''}</span>`}`;
    row.onclick = () => { state.activePage = i; renderPagesEditor(); scheduleRepaint(); };
    host.appendChild(row);
  });
  host.onchange = (e) => {
    const sel = e.target.closest('select[data-page]');
    if (!sel) return;
    const i = Number(sel.dataset.page);
    const t = byId(sel.value);
    if (!t) return;
    p.pages[i] = { ...p.pages[i], id: t.id, name: t.name, cells: t.cells, ratio: t.ratio };
    persistProject();
    renderPagesEditor();
    scheduleRepaint();
  };
}

/* ---------------- 导出 ---------------- */

function craftOpts() {
  const on = state.cfg?.craft !== false;
  return { tone: on, fxLines: on, bleed: on };
}

function renderForExport(pageIndex) {
  const p = state.project;
  const page = p.pages[pageIndex];
  const map = new Map(p.panels.map(x => [x.id, x]));
  const images = new Map();
  p.panels.forEach(x => { const el = imageEl(x); if (el) images.set(x.id, el); });
  const pagePanels = page.panelIds.map(id => map.get(id)).filter(Boolean);
  return renderPage({
    page, panels: pagePanels, images,
    width: 1400,
    bubbleFont: Number($('#rngBubble').value || 24) * 2.3,
    inkWidth: Number($('#selInk').value || 3.6) * 2.2,
    bw: styleOf(p.styleId).bw,
    pageNo: pageIndex + 1,
    ...craftOpts(),
  });
}

async function exportCurrentPage() {
  const p = state.project;
  if (!p?.pages?.length) { toast('还没有可导出的页', 'err'); return; }
  try {
    const cv = await renderForExport(state.activePage);
    const blob = await pageToBlob(cv);
    download(blob, `${safeName(p.title)}_第${String(state.activePage + 1).padStart(2, '0')}页.png`);
    toast('已导出当前页', 'ok');
  } catch (e) { toast(e.message, 'err'); }
}

async function exportZip() {
  const p = state.project;
  if (!p?.pages?.length) { toast('还没有可导出的页', 'err'); return; }
  const btn = $('#btnExportZip');
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = '<span class="spin"></span> 打包中…';
  try {
    const files = [];
    for (let i = 0; i < p.pages.length; i++) {
      btn.innerHTML = `<span class="spin"></span> 打包 ${i + 1}/${p.pages.length}`;
      const cv = await renderForExport(i);
      const blob = await pageToBlob(cv);
      files.push({ name: `${safeName(p.title)}/第${String(i + 1).padStart(2, '0')}页.png`, data: await blobToU8(blob) });
    }
    const csv = new Blob([sheetToCSV(p)], { type: 'text/csv;charset=utf-8' });
    files.push({ name: `${safeName(p.title)}/分镜表.csv`, data: await blobToU8(csv) });
    const projBlob = new Blob([JSON.stringify({ ...p, panels: p.panels.map(x => ({ ...x, img: '' })) }, null, 1)], { type: 'application/json' });
    files.push({ name: `${safeName(p.title)}/工程.json`, data: await blobToU8(projBlob) });

    const zip = makeZip(files);
    download(zip, `${safeName(p.title)}_白日梦漫想.zip`);
    toast('整本打包完成', 'ok');
  } catch (e) {
    toast('打包失败：' + e.message, 'err');
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}

/* ---------------- 设置 ---------------- */

function openSettings() {
  const c = state.cfg;
  $('#inpBase').value = c.base || '';
  $('#inpKey').value = c.key || '';
  $('#inpTextModel').value = c.textModel || '';
  $('#inpImageModel').value = c.imageModel || '';
  $('#selSizeMode').value = c.sizeMode || 'auto';
  $('#selConcurrency').value = String(c.concurrency || 2);
  $('#chkDemo').checked = !!c.demo;
  $('#chkLockChars').checked = c.lockChars !== false;
  $('#chkCraft').checked = c.craft !== false;
  $('#chkProxy').checked = !!c.proxy;
  $('#chkMotion').checked = c.motion !== false;
  $('#selRefMode').value = c.refMode || 'off';
  $('#inpRefUrl').value = c.refUrl || '';
  $('#refUrlField').hidden = (c.refMode || 'off') !== 'url';
  $$('.chip[data-preset]').forEach(x => x.classList.toggle('is-active', x.dataset.preset === (c.preset || 'bairimeng')));
  $('#modalSettings').hidden = false;
}

function saveSettings() {
  const c = state.cfg;
  c.base = normalizeBase($('#inpBase').value);
  c.key = $('#inpKey').value.trim();
  updateKeyNotice();
  c.textModel = $('#inpTextModel').value.trim();
  c.imageModel = $('#inpImageModel').value.trim();
  c.sizeMode = $('#selSizeMode').value;
  c.concurrency = Number($('#selConcurrency').value);
  c.demo = $('#chkDemo').checked;
  c.lockChars = $('#chkLockChars').checked;
  c.craft = $('#chkCraft').checked;
  c.proxy = $('#chkProxy').checked;
  c.motion = $('#chkMotion').checked;
  c.refMode = $('#selRefMode').value;
  c.refUrl = $('#inpRefUrl').value.trim();
  c.preset = $('.chip.is-active[data-preset]')?.dataset.preset || 'custom';
  LS.set(STORAGE.cfg, c);
  setMotion(c.motion !== false);
  $('#inpBase').value = c.base;
  $('#modalSettings').hidden = true;
  toast('已保存到本机', 'ok');
}

async function testConn() {
  const st = $('#connState');
  st.className = 'conn-state';
  st.textContent = '连接中…';
  const cfg = {
    base: normalizeBase($('#inpBase').value),
    key: $('#inpKey').value.trim(),
  };
  try {
    const models = await listModels(cfg);
    st.className = 'conn-state ok';
    st.textContent = `✓ 通了，共 ${models.length} 个模型`;
    fillModels(models);
  } catch (e) {
    st.className = 'conn-state bad';
    st.textContent = '✗ ' + e.message.slice(0, 90);
  }
}

function fillModels(models) {
  const dl = $('#modelList');
  dl.innerHTML = models.map(m => `<option value="${m}"></option>`).join('');
  const img = models.filter(m => IMAGE_MODEL_HINTS.test(m));
  let txt = models.filter(m => TEXT_MODEL_HINTS.test(m) && !IMAGE_MODEL_HINTS.test(m));
  if (!txt.length) txt = models.filter(m => !IMAGE_MODEL_HINTS.test(m));
  const ver = (m) => {
    const hit = String(m).match(/(\d+(?:\.\d+)?)/g);
    return hit ? Math.max(...hit.map(Number)) : 0;
  };
  const best = (list) => [...list].sort((a, b) => ver(b) - ver(a) || b.length - a.length)[0];
  const curImg = $('#inpImageModel').value.trim();
  const curTxt = $('#inpTextModel').value.trim();
  let swapped = '';
  if (img.length && (!curImg || !models.includes(curImg))) { $('#inpImageModel').value = best(img); swapped += `图像模型换成 ${best(img)}；`; }
  if (txt.length && (!curTxt || !models.includes(curTxt))) { $('#inpTextModel').value = best(txt); swapped += `文本模型换成 ${best(txt)}；`; }
  if (swapped) toast('这个账号里没有原来的模型，已自动改用：' + swapped.replace(/；$/, ''), 'ok');
  $('#modelHint').innerHTML =
    `识别到 <b>${txt.length}</b> 个文本模型、<b>${img.length}</b> 个图像模型。` +
    (img.length ? `图像可选：${img.slice(0, 6).join(' / ')}` : '没识别到图像模型，可手动填写。');
}

/* ---------------- 工程存取 ---------------- */

function saveProjectFile() {
  const p = state.project;
  if (!p) return;
  const blob = new Blob([JSON.stringify({ ...p, panels: p.panels.map(x => ({ ...x, img: '' })), _v: 1 }, null, 1)], { type: 'application/json' });
  download(blob, `${safeName(p.title)}_工程.json`);
  toast('工程已保存（不含图片）');
}

function loadProjectFile(file) {
  const fr = new FileReader();
  fr.onload = () => {
    try {
      const j = JSON.parse(fr.result);
      if (!j.panels || !Array.isArray(j.panels)) throw new Error('不是工程文件');
      j.panels.forEach(x => { if (!x.img) x.img = ''; x.status = x.img ? 'done' : 'idle'; });
      if (!j.pages || !j.pages.length) j.pages = autoLayout(j.panels, { format: j.format || 'page' });
      state.project = j;
      state.imgCache.clear();
      $('#inpTitle').value = j.title || '';
      $('#inpText').value = j.text || '';
      $('#selDensity').value = j.density || 'normal';
      $$('.seg-btn').forEach(b => b.classList.toggle('is-active', b.dataset.format === (j.format || 'page')));
      renderStyleGrid();
      updateTextMeta();
      persistProject();
      setStep(2);
      toast('工程已载入', 'ok');
    } catch (e) { toast('读取失败：' + e.message, 'err'); }
  };
  fr.readAsText(file);
}

/* ---------------- 阅读模式 ---------------- */

async function openReader() {
  const p = state.project;
  if (!p?.pages?.length) { toast('还没有成页', 'err'); return; }
  const body = $('#readerBody');
  body.innerHTML = '<p style="color:#c9c0aa">渲染中…</p>';
  $('#reader').hidden = false;
  body.innerHTML = '';
  for (let i = 0; i < p.pages.length; i++) {
    const cv = await renderForExport(i);
    const b = await pageToBlob(cv);
    const img = document.createElement('img');
    img.src = URL.createObjectURL(b);
    img.alt = `第${i + 1}页`;
    body.appendChild(img);
  }
}

/* ---------------- 示例文本 ---------------- */

const SAMPLE = `第一章 雪夜叩门

长安城的雪下到第三日，朱雀大街上的车辙都被填平了。

沈砚拢了拢被雪打湿的衣襟，抬手推开那扇朱漆剥落的门。门轴发出一声悠长的呻吟，像谁在黑暗里叹了口气。

“你终于来了。”女子背对着他站在窗前，声音比屋外的雪还冷，“我等了你三年。”

沈砚停在门槛外，没有进去。“你等的是另一个人。”他说，“他从三年前那一夜起，就再没出过宫门。”

窗纸被风掀了一下，烛火猛地矮了半截。女子终于回过头来——她的右眼上覆着一层薄薄的银箔，在烛光里像一枚被冻住的月亮。

“那你也该知道，”她慢慢走近，袖口滑落，露出一截缠着黑绳的手腕，“今晚过后，这长安城里，只能活一个姓沈的。”

“砰——”

门在她身后自己关上了。雪涌进来一线，很快又被暖气融化。`;

/* ---------------- 结构操作 ---------------- */

function relayoutAll() {
  const p = state.project;
  if (!p?.panels?.length) { toast('还没有分镜', 'err'); return; }
  p.pages = autoLayout(p.panels, { format: p.format });
  state.activePage = 0;
  persistProject();
  if (state.step === 4) renderPagesEditor();
  renderPanels();
  scheduleRepaint();
  toast(`重新排成 ${p.pages.length} 页`);
}

function addBlankPanel() {
  const p = ensureProject();
  p.panels.push({
    id: uid('pn'), index: p.panels.length + 1, shot: '中景',
    scene: '', action: '', importance: 3, dialogue: [], img: '', status: 'idle', error: '',
  });
  p.pages = autoLayout(p.panels, { format: p.format });
  renderPanels(); persistProject(); scheduleRepaint();
}

/* ---------------- 事件绑定 ---------------- */

function bindEvents() {
  const p = () => state.project;

  $$('.step').forEach(b => b.onclick = () => {
    const n = Number(b.dataset.step);
    if (n >= 2 && !(p()?.panels?.length)) { toast('先在第 1 步拆分镜', 'err'); return; }
    setStep(n);
  });

  $('#btnSettings').onclick = openSettings;
  $('#btnGuide').onclick = () => { $('#guide').hidden = false; };
  $$('#guide [data-guide-close]').forEach(el => el.onclick = () => { $('#guide').hidden = true; });
  $('#btnNextTo3').onclick = () => setStep(3);
  $('#btnNextTo4').onclick = () => setStep(4);
  $('#btnEmptySample').onclick = () => {
    $('#inpText').value = SAMPLE;
    $('#inpTitle').value = $('#inpTitle').value || '雪夜叩门';
    updateTextMeta();
    toast('示例已填入，点「开始拆分镜」');
  };
  $('#styleGroups').onclick = (e) => {
    const b = e.target.closest('[data-group]');
    if (!b) return;
    state.styleGroup = b.dataset.group;
    $$('#styleGroups .chip').forEach(x => x.classList.toggle('is-active', x === b));
    renderStyleGrid();
  };
  $$('#modalSettings [data-close]').forEach(el => el.onclick = () => { $('#modalSettings').hidden = true; });

  $$('.chip[data-preset]').forEach(chip => chip.onclick = () => {
    $$('.chip[data-preset]').forEach(x => x.classList.toggle('is-active', x === chip));
    const v = PRESETS[chip.dataset.preset];
    if (v?.base) $('#inpBase').value = v.base;
    if (v?.text) $('#inpTextModel').value = v.text;
    if (v?.image) $('#inpImageModel').value = v.image;
    if (chip.dataset.preset === 'custom') $('#inpBase').focus();
  });

  $('#btnTest').onclick = testConn;
  $('#btnModels').onclick = testConn;
  $('#btnSaveCfg').onclick = saveSettings;
  $('#btnClearKey').onclick = () => {
    $('#inpKey').value = '';
    state.cfg.key = '';
    LS.set(STORAGE.cfg, state.cfg);
    toast('已清空密钥');
  };

  $('#btnClearProject').onclick = async () => {
    if (!confirm('清空当前作品？分镜、成页和已出画的原图都会删掉，不可恢复。')) return;
    const ids = (state.project?.panels || []).map(x => x.id);
    for (const id of ids) await delImage(id);
    LS.del(STORAGE.project);
    state.project = null;
    state.imgCache.clear();
    state.thumbs.clear();
    $('#inpText').value = '';
    $('#inpTitle').value = '';
    $('#panels').innerHTML = '';
    $('#thumbs').innerHTML = '';
    $('#pagesEditor').innerHTML = '';
    $('#pagesHost').innerHTML = '';
    $('#emptyPaper').style.display = 'flex';
    refreshLibBadge();
    closeLibrary();
    setStep(1);
    updateTextMeta();
    toast('已清空，可以开新故事了', 'ok');
  };

  $('#btnSplit').onclick = () => doSplit(false);
  $('#btnOneClick').onclick = () => doSplit(true);
  $('#btnSample').onclick = () => {
    $('#inpText').value = SAMPLE;
    $('#inpTitle').value = $('#inpTitle').value || '雪夜叩门';
    updateTextMeta();
    toast('示例已填入，点「开始拆分镜」');
  };
  $('#fileTxt').onchange = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fr = new FileReader();
    fr.onload = () => {
      $('#inpText').value = String(fr.result);
      if (!$('#inpTitle').value) $('#inpTitle').value = f.name.replace(/\.[^.]+$/, '');
      updateTextMeta();
      toast('已导入 ' + f.name);
    };
    fr.readAsText(f, 'utf-8');
    e.target.value = '';
  };
  $('#inpText').addEventListener('input', () => {
    updateTextMeta();
    const pr = p(); if (pr) { pr.text = $('#inpText').value; persistProject(); }
  });
  $('#selDensity').onchange = updateTextMeta;

  $$('#segFormat .seg-btn').forEach(b => b.onclick = () => {
    $$('#segFormat .seg-btn').forEach(x => x.classList.toggle('is-active', x === b));
    const pr = ensureProject();
    pr.format = b.dataset.format;
    if (pr.panels.length) { pr.pages = autoLayout(pr.panels, { format: pr.format }); renderPanels(); persistProject(); scheduleRepaint(); }
  });

  $('#btnLayoutAll').onclick = relayoutAll;
  $('#btnAddPanel').onclick = addBlankPanel;
  $('#btnExportSheet').onclick = () => {
    if (!p()?.panels?.length) { toast('还没有分镜', 'err'); return; }
    download(new Blob([sheetToCSV(p())], { type: 'text/csv;charset=utf-8' }), `${safeName(p().title)}_分镜表.csv`);
    toast('分镜表已导出');
  };

  $('#btnGenAll').onclick = () => generateAll();
  $('#btnGenFirst').onclick = () => {
    const first = p()?.panels?.[0];
    if (!first) { toast('还没有分镜', 'err'); return; }
    generateAll([first.id]);
  };
  $('#btnGenStop').onclick = () => {
    state.abort?.abort();
    toast('已停止');
  };
  $('#thumbs').onclick = (e) => {
    const b = e.target.closest('[data-regen]');
    if (b) { generateOne(b.dataset.regen, true); return; }
    const t = e.target.closest('.thumb');
    if (t?.dataset.open) openLightbox(t.dataset.open);
  };

  $('#rngBubble').oninput = scheduleRepaint;
  $('#selInk').onchange = scheduleRepaint;

  $('#btnExportZip').onclick = exportZip;
  $('#btnExportPng').onclick = exportCurrentPage;
  $('#btnSaveProject').onclick = saveProjectFile;
  $('#fileProject').onchange = (e) => {
    const f = e.target.files?.[0];
    if (f) loadProjectFile(f);
    e.target.value = '';
  };

  const rbtn = $('#btnReader');
  if (rbtn) rbtn.onclick = openReader;
  $('#btnReaderClose').onclick = () => { $('#reader').hidden = true; $('#readerBody').innerHTML = ''; };

  $('#zoomIn').onclick = () => { state.zoom = clamp(state.zoom + 0.12, 0.5, 1.6); $('#zoomVal').textContent = Math.round(state.zoom * 100) + '%'; scheduleRepaint(); };
  $('#zoomOut').onclick = () => { state.zoom = clamp(state.zoom - 0.12, 0.5, 1.6); $('#zoomVal').textContent = Math.round(state.zoom * 100) + '%'; scheduleRepaint(); };

  $('#canvasScroll').addEventListener('click', (e) => {
    const card = e.target.closest('.page-card');
    if (!card) return;
    state.activePage = Number(card.dataset.page);
    $$('.page-card').forEach(c => { c.style.outline = ''; c.style.outlineOffset = ''; });
    card.style.outline = '1px solid rgba(217,164,65,.75)'; card.style.outlineOffset = '6px';
    if (state.step === 4) renderPagesEditor();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); doSplit(false); }
    if (e.key === 'Escape') {
      $('#modalSettings').hidden = true;
      if (!$('#lightbox').hidden) closeLightbox();
      $('#guide').hidden = true;
      if (!$('#library').hidden) closeLibrary();
      if (!$('#reader').hidden) { $('#reader').hidden = true; $('#readerBody').innerHTML = ''; }
    }
  });


  /* 资产库 */
  $('#btnAssets').onclick = openAssets;
  $('#btnAssetClose').onclick = closeAssets;
  $('#btnAssetGenAll').onclick = async (e) => {
    const btn = e.currentTarget;
    if (btn.dataset.busy === '1') return;
    const todo = [];
    ASSET_KINDS.forEach(k => assetList(k.key).forEach(it => { if (!assetReady(it)) todo.push([k.key, it.id]); }));
    if (!todo.length) { toast('资产都齐了，可以整本出画了', 'ok'); return; }
    btn.dataset.busy = '1';
    const old = btn.innerHTML;
    let ok = 0, fail = 0;
    for (let i = 0; i < todo.length; i++) {
      const [k, id] = todo[i];
      btn.innerHTML = `✦ 补齐中 ${i + 1}/${todo.length}`;
      const it = assetOf(k, id);
      it._st = 'running';
      const done = await genAssetImage(k, id, null) || await genAssetImage(k, id, null);
      done ? ok++ : fail++;
      renderAssets();
    }
    btn.innerHTML = old;
    btn.dataset.busy = '0';
    toast(fail ? `补齐 ${ok} 张，${fail} 张失败，可单张重试` : `${ok} 张资产全部就绪`, fail ? 'err' : 'ok');
  };
  $('#assetBody').oninput = (e) => {
    const card = e.target.closest('.asset-card');
    if (!card) return;
    const it = assetOf(card.dataset.kind, card.dataset.aid);
    if (!it) return;
    if (e.target.classList.contains('asset-name')) it.name = e.target.value.trim() || it.name;
    else if (e.target.classList.contains('asset-desc')) {
      if (card.dataset.kind === 'characters') it.appearance = e.target.value;
      else it.desc = e.target.value;
    }
    persistProject();
  };
  let pendingUpload = null;
  $('#assetBody').onclick = (e) => {
    const addBtn = e.target.closest('[data-add]');
    if (addBtn) {
      const kind = addBtn.dataset.add;
      const list = assetList(kind);
      const it = { id: uid(kind === 'characters' ? 'ch' : kind === 'scenes' ? 'sc' : 'pr'), name: '新资产', desc: '' };
      list.push(it);
      ensureAssetStore(state.project);
      persistProject();
      renderAssets();
      return;
    }
    const card = e.target.closest('.asset-card');
    if (!card) return;
    const kind = card.dataset.kind, id = card.dataset.aid;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    if (act === 'gen') genAssetImage(kind, id, e.target.closest('button'));
    if (act === 'up') { pendingUpload = { kind, id }; const f = $('#assetFile'); f.value = ''; f.click(); }
    if (act === 'del') {
      const it = assetOf(kind, id);
      if (!it) return;
      if (it.imgKey) delImage(it.imgKey);
      delete it.img; delete it.imgKey; delete it.refUrl;
      persistProject();
      renderAssets();
      toast('已清掉参考图');
    }
  };
  $('#assetFile').onchange = (e) => {
    const f = e.target.files?.[0];
    if (f && pendingUpload) uploadAssetImage(pendingUpload.kind, pendingUpload.id, f);
    pendingUpload = null;
    e.target.value = '';
  };
  $('#btnLibrary').onclick = openLibrary;
  $('#btnGoLibrary').onclick = openLibrary;
  $('#btnLibClose').onclick = closeLibrary;
  $('#btnLibZip').onclick = exportLibraryZip;
  $('#libFilter').onclick = (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    state.libFilter = b.dataset.filter;
    $$('#libFilter .seg-btn').forEach(x => x.classList.toggle('is-active', x === b));
    renderLibrary();
  };
  $('#libGrid').onclick = (e) => {
    const it = e.target.closest('[data-lib]');
    if (it) openLightbox(it.dataset.lib);
  };
  $('#library').addEventListener('click', (e) => {
    if (e.target.id === 'library') closeLibrary();
  });

  /* 大图 */
  $('#lbClose').onclick = closeLightbox;
  $$('#lightbox [data-lb-close]').forEach(el => el.onclick = closeLightbox);
  $('#lbDownload').onclick = () => state.libItem && downloadPanelImage(state.libItem);
  $('#lbRegen').onclick = () => {
    const id = state.libItem;
    closeLightbox();
    if (id) { setStep(3); generateOne(id, true); }
  };

  bindPanelEvents();
  window.addEventListener('resize', () => { scheduleRepaint(); moveStepInk($('#steps'), state.step - 1); });
}

/* ---------------- 初始化 ---------------- */

function restore() {
  const p = state.project;
  if (p) {
    $('#inpTitle').value = p.title || '';
    $('#inpText').value = p.text || '';
    $('#selDensity').value = p.density || 'normal';
    $('#selLang').value = p.lang || 'zh';
    $$('#segFormat .seg-btn').forEach(b => b.classList.toggle('is-active', b.dataset.format === (p.format || 'page')));
    $('#inpBase').placeholder = state.cfg.base || '-';
    if (p.panels?.length && !p.pages?.length) p.pages = autoLayout(p.panels, { format: p.format || 'page' });
  }
  updateTextMeta();
  renderStyleGrid();
  if (p?.panels?.length) { renderChars(); renderPanels(); }
  scheduleRepaint();
}

async function hydrateImages() {
  const p = state.project;
  if (!p?.panels?.length) return;
  let hit = 0;
  for (const x of p.panels) {
    if (x.img || !x.hasImg) continue;
    const d = await getImage(x.id);
    if (typeof d === 'string' && d.startsWith('data:')) { x.img = d; hit++; }
  }
  if (hit) {
    updateThumbs();
    scheduleRepaint();
    refreshLibBadge();
  }
}

function init() {
  bindEvents();
  restore();
  initFx();
  setMotion(state.cfg.motion !== false);
  moveStepInk($('#steps'), 0);
  requestAnimationFrame(() => moveStepInk($('#steps'), 0));
  if (state.cfg.refMode === 'url') $('#refUrlField').hidden = false;
  hydrateImages();
  hydrateAssets();
  updateKeyNotice();
}

init();

