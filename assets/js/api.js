/* ============================================================
   api.js —— OpenAI 兼容接口客户端（纯浏览器直连）
   ============================================================ */

/** 规范化 Base URL：允许用户只填域名 */
export function normalizeBase(input) {
  let b = (input || '').trim().replace(/\/+$/, '');
  if (!b) return '';
  b = b.replace(/\/chat\/completions$/i, '').replace(/\/images\/generations$/i, '');
  if (!/\/(v1|v1beta|api\/v3|openai\/v1)$/i.test(b)) b += '/v1';
  return b;
}

function withTimeout(ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return { signal: c.signal, done: () => clearTimeout(t), ctrl: c };
}

async function readErr(res) {
  let txt = '';
  try { txt = await res.text(); } catch {}
  try {
    const j = JSON.parse(txt);
    const m = j?.error?.message || j?.message || j?.error || j?.msg;
    if (m) return String(m);
  } catch {}
  return txt.slice(0, 200) || ('HTTP ' + res.status);
}

/** 底层 POST */
async function post(cfg, path, body, { timeout = 120000, signal } = {}) {
  const base = normalizeBase(cfg.base);
  if (!base) throw new Error('还没填接口地址（设置 → 接口地址）');
  const t = withTimeout(timeout);
  const onAbort = () => t.ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.key ? { Authorization: 'Bearer ' + cfg.key } : {}),
      },
      body: JSON.stringify(body),
      signal: t.signal,
    });
    if (!res.ok) {
      const msg = await readErr(res);
      const e = new Error(`接口 ${res.status}：${msg}`);
      e.status = res.status;
      e.raw = msg;
      throw e;
    }
    return await res.json();
  } finally {
    t.done();
    signal?.removeEventListener('abort', onAbort);
  }
}

async function get(cfg, path, { timeout = 30000 } = {}) {
  const base = normalizeBase(cfg.base);
  const t = withTimeout(timeout);
  try {
    const res = await fetch(base + path, {
      headers: { ...(cfg.key ? { Authorization: 'Bearer ' + cfg.key } : {}) },
      signal: t.signal,
    });
    if (!res.ok) throw new Error(`接口 ${res.status}：${await readErr(res)}`);
    return await res.json();
  } finally { t.done(); }
}

/* ---------------- 模型列表 ---------------- */

export async function listModels(cfg) {
  const j = await get(cfg, '/models');
  const arr = j?.data || j?.models || j?.result || [];
  return arr.map(m => (typeof m === 'string' ? m : (m.id || m.name || m.model))).filter(Boolean);
}

/* ---------------- 文本 ---------------- */

export async function chatText(cfg, { system, user, temperature = 0.7, maxTokens = 4096, json = false, signal }) {
  const body = {
    model: cfg.textModel,
    messages: [
      ...(system ? [{ role: 'system', content: system }] : []),
      { role: 'user', content: user },
    ],
    temperature,
    max_tokens: maxTokens,
    stream: false,
  };
  if (json) body.response_format = { type: 'json_object' };

  let j;
  try {
    j = await post(cfg, '/chat/completions', body, { timeout: 180000, signal });
  } catch (e) {
    // 部分中转不支持 response_format，降级重试一次
    if (json && e.status && e.status >= 400 && e.status < 500) {
      delete body.response_format;
      j = await post(cfg, '/chat/completions', body, { timeout: 180000, signal });
    } else throw e;
  }

  const msg = j?.choices?.[0]?.message;
  let content = msg?.content;
  if (Array.isArray(content)) content = content.map(c => c.text || '').join('');
  if (!content && msg?.reasoning_content) content = msg.reasoning_content;
  if (!content && j?.output_text) content = j.output_text;
  if (!content) throw new Error('模型没有返回内容（可能被内容审核拦截，或该模型不支持 chat 接口）');
  return String(content);
}

/** 从任意文本里抠出第一个 JSON 对象/数组 */
/**
 * 定位：看图找出每个角色头部中心的相对坐标（0~1）。
 * 气泡尾巴能不能指对人，全靠这一步——猜站位不如直接看图。
 */
export async function locateFaces(cfg, dataUrl, names, { signal } = {}) {
  const list = (names || []).filter(Boolean);
  if (!list.length || !dataUrl) return {};
  const prompt = `画面里可能出现这些角色：${list.join('、')}。
请只看图，找出**实际出现在画面里**的每个人的头部中心，给出相对坐标（以图片左上角为原点，x、y 都是 0~1 的小数，1 表示整幅宽/高）。
只输出 JSON，不要解释：
{"people":[{"name":"角色名（必须从上面列表里选，找不到就省略这个角色）","x":0.5,"y":0.3,"facing":"left"}]}
facing 填这个人脸朝的方向：left / right / front。`;
  const body = {
    model: cfg.textModel,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: prompt },
        { type: 'image_url', image_url: { url: dataUrl } },
      ],
    }],
    temperature: 0.1,
    max_tokens: 500,
    stream: false,
  };
  const j = await post(cfg, '/chat/completions', body, { timeout: 120000, signal });
  const msg = j?.choices?.[0]?.message;
  let content = msg?.content;
  if (Array.isArray(content)) content = content.map(c => c.text || '').join('');
  const obj = extractJSON(String(content || '{}'));
  const out = {};
  for (const p of obj.people || []) {
    const name = String(p.name || '').trim();
    const x = Number(p.x), y = Number(p.y);
    if (!name || !list.includes(name)) continue;
    if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) continue;
    out[name] = { x, y, facing: String(p.facing || '').toLowerCase() };
  }
  return out;
}

export function extractJSON(text) {
  let s = String(text || '').trim();
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const tryParse = (str) => { try { return JSON.parse(str); } catch { return null; } };
  let v = tryParse(s);
  if (v) return v;

  const start = s.search(/[[{]/);
  if (start < 0) throw new Error('模型返回里找不到 JSON，重试或换更强的文本模型');
  const openCh = s[start];
  const closeCh = openCh === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) {
        const sliced = s.slice(start, i + 1);
        v = tryParse(sliced);
        if (v) return v;
        // 常见修复：去尾逗号
        v = tryParse(sliced.replace(/,\s*([}\]])/g, '$1'));
        if (v) return v;
        break;
      }
    }
  }
  throw new Error('模型返回的 JSON 解析失败，可点重试（或换更强的文本模型）');
}

/* ---------------- 图片 ---------------- */

const SIZE_TABLE = {
  auto: null,
  square: '1024x1024',
  portrait: '1024x1536',
};

export function pickSize(cellAspect, mode = 'auto', apiSize = '') {
  if (apiSize) return apiSize;
  if (mode === 'square') return '1024x1024';
  if (mode === 'portrait') return '1024x1536';
  // 依据格子宽高比
  if (cellAspect >= 1.45) return '1536x1024';
  if (cellAspect >= 1.1) return '1280x1024';
  if (cellAspect <= 0.62) return '1024x1536';
  if (cellAspect <= 0.88) return '1024x1280';
  return '1024x1024';
}

/** 从各种奇形怪状的返回里找出图片 */
function digImage(j) {
  const out = { url: '', b64: '', revised: '' };
  const seen = new Set();
  const walk = (node, depth = 0) => {
    if (!node || depth > 6 || seen.has(node)) return;
    if (typeof node === 'string') {
      if (/^https?:\/\//.test(node) && /\.(png|jpe?g|webp|gif)(\?|$)/i.test(node) && !out.url) out.url = node;
      else if (node.startsWith('data:image/') && !out.b64) out.b64 = node;
      return;
    }
    if (typeof node !== 'object') return;
    seen.add(node);
    for (const [k, v] of Object.entries(node)) {
      if (k === 'b64_json' && typeof v === 'string' && !out.b64) out.b64 = 'data:image/png;base64,' + v;
      else if ((k === 'url' || k === 'image_url' || k === 'image' || k === 'img') && typeof v === 'string' && !out.url) {
        if (v.startsWith('data:image/')) { if (!out.b64) out.b64 = v; }
        else if (/^https?:\/\//.test(v)) out.url = v;
      } else if (k === 'revised_prompt' && typeof v === 'string') out.revised = v;
      else if (k === 'content' && typeof v === 'string' && !out.url && !out.b64) {
        const m = v.match(/https?:\/\/[^\s"')\]]+?\.(?:png|jpe?g|webp)/i);
        const d = v.match(/data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+/);
        if (m) out.url = m[0];
        else if (d) out.b64 = d[0];
      } else walk(v, depth + 1);
    }
  };
  walk(j);
  return out;
}

export async function genImage(cfg, { prompt, negative, size = '1024x1024', signal, n = 1, image = '', asUrl = false }) {
  const body = {
    model: cfg.imageModel,
    prompt: negative ? `${prompt}\n\n【避免出现】${negative}` : prompt,
    n,
    size,
    // 优先要 base64：跨站图床多半没开 CORS，拿不到二进制就没法导出
    response_format: asUrl ? 'url' : 'b64_json',
  };
  // 参考图（图生图）：多数中转沿用 OpenAI 的 image 字段，个别用 image_url
  if (image) body.image = image;
  let j;
  try {
    j = await post(cfg, '/images/generations', body, { timeout: 240000, signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    // 尺寸/参考图参数不被接受时，退一步用最保守参数（保留提示词，放弃参考图）
    const fallback = { model: cfg.imageModel, prompt: body.prompt, n: 1 };
    try {
      j = await post(cfg, '/images/generations', fallback, { timeout: 240000, signal });
    } catch (e2) {
      // 再退一步：只发尺寸
      j = await post(cfg, '/images/generations', { model: cfg.imageModel, prompt: body.prompt, n: 1, size }, { timeout: 240000, signal });
    }
  }
  let found = digImage(j);
  if (!found.url && !found.b64) {
    // 有些中转只认 response_format:url，再试一次
    try {
      j = await post(cfg, '/images/generations', { ...body, response_format: 'url' }, { timeout: 240000, signal });
      found = digImage(j);
    } catch {}
  }
  if (!found.url && !found.b64) {
    const s = JSON.stringify(j).slice(0, 300);
    throw new Error('接口没有返回图片内容：' + s);
  }
  return found;
}

/** 把远程图片转成 dataURL（避免 canvas 污染；失败时按需走图片代理） */
export async function imageToDataURL(src, { proxy = false, signal } = {}) {
  if (!src) throw new Error('空图片地址');
  if (src.startsWith('data:')) return src;
  const tryFetch = async (u) => {
    const res = await fetch(u, { mode: 'cors', signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await res.blob();
    return await new Promise((ok, no) => {
      const fr = new FileReader();
      fr.onload = () => ok(fr.result);
      fr.onerror = () => no(new Error('读取图片失败'));
      fr.readAsDataURL(blob);
    });
  };
  try {
    return await tryFetch(src);
  } catch (e) {
    const proxied = 'https://images.weserv.nl/?url=' + encodeURIComponent(src.replace(/^https?:\/\//, ''));
    if (proxy || true) {
      try { return await tryFetch(proxied); } catch (e2) {
        // 最后兜底：直接给地址，渲染时可能污染画布（导出会提示）
        return src;
      }
    }
    return src;
  }
}

/* ---------------- 连接测试 ---------------- */

export async function testConnection(cfg) {
  const models = await listModels(cfg);
  return models;
}
