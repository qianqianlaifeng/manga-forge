/* ============================================================
   render.js —— 成页渲染：宫格 / 描边 / 气泡 / 旁白 / 拟声
   ============================================================ */

import { INSETS } from './layout.js';

const HAND_FONT = `'LXGW WenKai','LXGW WenKai Screen','Kaiti SC','STKaiti','KaiTi','楷体',serif`;

const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/* ---------- 文字排版 ---------- */

const NO_START = '，。、；：？！）」』】〉…,.!?:;)]}';

export function wrapText(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  const chars = Array.from(String(text || '').replace(/\s+/g, ' '));
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = line + ch;
    if (ctx.measureText(next).width > maxWidth && line) {
      let cut = line;
      // 避免标点落在行首
      if (NO_START.includes(ch) && cut.length > 1) { cut += ch; }
      lines.push(cut);
      line = NO_START.includes(ch) && cut.endsWith(ch) ? '' : ch;
    } else {
      line = next;
    }
  }
  if (line.trim()) lines.push(line);
  return lines.length ? lines : [''];
}

/* ---------- 手绘笔画 ---------- */

function wobblyLine(ctx, x1, y1, x2, y2, rng, amp = 1.1) {
  const seg = Math.max(2, Math.round(Math.hypot(x2 - x1, y2 - y1) / 34));
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i <= seg; i++) {
    const t = i / seg;
    const x = x1 + (x2 - x1) * t + (rng() - .5) * amp;
    const y = y1 + (y2 - y1) * t + (rng() - .5) * amp;
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

function wobblyRect(ctx, x, y, w, h, rng, amp = 1.2) {
  const j = () => (rng() - .5) * amp * 2;
  const pts = [
    [x + j(), y + j()], [x + w + j(), y + j()],
    [x + w + j(), y + h + j()], [x + j(), y + h + j()],
  ];
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  ctx.lineTo(pts[1][0], pts[1][1]);
  ctx.lineTo(pts[2][0], pts[2][1]);
  ctx.lineTo(pts[3][0], pts[3][1]);
  ctx.closePath();
}

function ellipsePath(ctx, cx, cy, rx, ry, rng, noise = 1.2, seg = 40) {
  ctx.beginPath();
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const n = 1 + (rng() - .5) * (noise / Math.max(rx, ry));
    const x = cx + Math.cos(a) * rx * n;
    const y = cy + Math.sin(a) * ry * n;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
}

function starburstPath(ctx, cx, cy, rx, ry, spikes = 13, rng) {
  ctx.beginPath();
  for (let i = 0; i <= spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
    const k = i % 2 ? 1 : 1.22 + rng() * .12;
    const x = cx + Math.cos(a) * rx * k;
    const y = cy + Math.sin(a) * ry * k;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
}

function cloudPath(ctx, cx, cy, rx, ry, rng) {
  ctx.beginPath();
  const bumps = 11;
  for (let i = 0; i <= bumps; i++) {
    const a = (i / bumps) * Math.PI * 2;
    const r = 1 + (i % 2 ? .06 : .13);
    const x = cx + Math.cos(a) * rx * r;
    const y = cy + Math.sin(a) * ry * r;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath();
}


/** 画面细节图：把格子缩成小网格，统计每格边缘能量，用来找"安静"的空白区放气泡 */
function detailMap(img, rect, cols = 18, rows = 24, geom = null) {
  const cv = document.createElement('canvas');
  cv.width = cols; cv.height = rows;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  let sx, sy, sw, sh;
  if (geom) {
    const sc = geom.scale;
    sx = (rect.x - geom.dx) / sc; sy = (rect.y - geom.dy) / sc;
    sw = rect.w / sc; sh = rect.h / sc;
  } else {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const ir = iw / ih, rr = rect.w / rect.h;
    if (ir > rr) { sh = ih; sw = sh * rr; sx = (iw - sw) / 2; sy = 0; }
    else { sw = iw; sh = sw / rr; sx = 0; sy = (ih - sh) / 2; }
  }
  try { ctx.drawImage(img, sx, sy, sw, sh, 0, 0, cols, rows); } catch { return null; }
  let d;
  try { d = ctx.getImageData(0, 0, cols, rows).data; } catch { return null; }
  const lum = new Float32Array(cols * rows);
  for (let i = 0; i < lum.length; i++) lum[i] = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) / 255;
  const busy = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const c = lum[y * cols + x];
      let g = 0;
      if (x + 1 < cols) g += Math.abs(c - lum[y * cols + x + 1]);
      if (y + 1 < rows) g += Math.abs(c - lum[(y + 1) * cols + x]);
      if (x > 0) g += Math.abs(c - lum[y * cols + x - 1]) * 0.5;
      if (y > 0) g += Math.abs(c - lum[(y - 1) * cols + x]) * 0.5;
      busy[y * cols + x] = g;
    }
  }
  return { busy, cols, rows };
}

/** 一块矩形覆盖区域的"热闹程度"，越大越不适合放字 */
function areaBusy(map, box, rect) {
  if (!map) return 0.35;
  const c0 = Math.max(0, Math.floor((box.x - rect.x) / rect.w * map.cols));
  const c1 = Math.min(map.cols - 1, Math.floor((box.x + box.w - rect.x) / rect.w * map.cols));
  const r0 = Math.max(0, Math.floor((box.y - rect.y) / rect.h * map.rows));
  const r1 = Math.min(map.rows - 1, Math.floor((box.y + box.h - rect.y) / rect.h * map.rows));
  let sum = 0, n = 0;
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { sum += map.busy[r * map.cols + c]; n++; }
  return n ? Math.min(1, (sum / n) * 6) : 0.4;
}

/* ---------- 气泡文字测算 ---------- */

function fitText(ctx, text, maxW, baseSize, maxLines = 5) {
  let size = baseSize;
  let lines = [];
  for (; size >= baseSize * 0.58; size -= 1) {
    ctx.font = `${size}px ${HAND_FONT}`;
    lines = wrapText(ctx, text, maxW);
    if (lines.length <= maxLines && lines.length * size * 1.32 <= maxW * 2.1) break;
  }
  // 孤字：末行只剩一两个字很难看，先试着少一行等分，再试等分同一行数
  if (lines.length > 1) {
    const bare = (l) => (l || '').replace(/[。！？…，、；：""'']/g, '').length;
    if (bare(lines[lines.length - 1]) <= 2) {
      // 以"字 + 紧跟的标点"为一个单元，按单元等分，句读才不会甩到下一行开头
      const units = [];
      for (const ch of lines.join('')) {
        if (/[，。、；：？！…）"'']/.test(ch) && units.length) units[units.length - 1] += ch;
        else units.push(ch);
      }
      const trySplit = (n) => {
        if (n < 1 || units.length < n) return null;
        const per = Math.ceil(units.length / n);
        const arr = [];
        for (let i = 0; i < n; i++) arr.push(units.slice(i * per, (i + 1) * per).join(''));
        const filled = arr.filter(Boolean);
        if (filled.length !== n) return null;
        ctx.font = `${size}px ${HAND_FONT}`;
        const okW = filled.every(l => ctx.measureText(l).width <= maxW * 1.04);
        const okTail = bare(filled[filled.length - 1]) >= 2;
        return okW && okTail ? filled : null;
      };
      lines = trySplit(lines.length - 1) || trySplit(lines.length) || lines;
    }
  }
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    const last = lines[maxLines - 1] || '';
    lines[maxLines - 1] = last.slice(0, Math.max(1, last.length - 1)) + '…';
  }
  return { size, lines };
}

function measureLines(ctx, lines, size) {
  ctx.font = `${size}px ${HAND_FONT}`;
  const textW = Math.max(...lines.map(l => ctx.measureText(l).width));
  const lineH = size * 1.34;
  const blockH = (lines.length - 1) * lineH + size * 1.06;
  return { textW, lineH, blockH };
}

/** 按文字块反推气泡尺寸：椭圆/爆炸框的弧线会吃掉边角，必须留够内缩 */
function bubbleBox(type, textW, blockH, size) {
  if (type === 'narration') {
    return { bw: textW + size * 1.0, bh: blockH + size * 0.72 };
  }
  const halfW = textW / 2 + size * 0.34;
  const halfH = blockH / 2 + size * 0.26;
  const ry = halfH * (type === 'shout' ? 1.62 : type === 'thought' ? 1.5 : 1.44);
  const k = Math.sqrt(Math.max(0.25, 1 - Math.pow(halfH / ry, 2)));
  let rx = halfW / k;
  if (type === 'shout') rx *= 1.12;
  if (type === 'thought') rx *= 1.06;
  return { bw: rx * 2, bh: ry * 2 };
}

/**
 * 在格子内排布气泡。
 * 硬规则：气泡（含它长出来的尾巴根部）绝不许压住任何一张脸；宁可缩小字号、
 * 宁可让气泡压过格线飘到页边，也不许糊脸。
 */
function planBubbles(ctx, cell, entries, { baseFont = 24, map = null, blocked = [], limit = 3 } = {}) {
  const pad = Math.max(8, Math.min(cell.w, cell.h) * 0.055);
  const inner = { x: cell.x + pad, y: cell.y + pad, w: cell.w - pad * 2, h: cell.h - pad * 2 };
  const area = { x: inner.x, y: inner.y, w: inner.w, h: inner.h };
  const occupied = [];
  const out = [];
  const fb = Math.max(12, Math.min(baseFont, cell.w * 0.07, cell.h * 0.062));

  const inter = (a, b) => {
    const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    return x * y;
  };
  // 线段是否穿过某个矩形（尾巴不许从脸上划过去）
  const segHits = (p0, p1, r) => {
    for (let i = 1; i < 12; i++) {
      const t = i / 12;
      const x = p0.x + (p1.x - p0.x) * t, y = p0.y + (p1.y - p0.y) * t;
      if (x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h) return true;
    }
    return false;
  };

  // 说话人优先占好位置，旁白最后补空
  const ordered = [...entries]
    .sort((a, b) => (a.type === 'narration' ? 1 : 0) - (b.type === 'narration' ? 1 : 0))
    .slice(0, limit);

  ordered.forEach((e) => {
    const type = e.type || 'speech';
    const isNarr = type === 'narration';
    const side = (e.side === 'L' || e.side === 'R') ? e.side : '';
    const anchor = e.anchor
      || (side === 'L' ? { x: cell.x + cell.w * 0.28, y: cell.y + cell.h * 0.3 }
        : side === 'R' ? { x: cell.x + cell.w * 0.72, y: cell.y + cell.h * 0.3 }
          : side === 'C' ? { x: cell.x + cell.w * 0.5, y: cell.y + cell.h * 0.3 } : null);

    let pick = null;
    let fallback = null;

    for (const gate of [0.5, 0.72, 9]) {
    for (const scale of [1, 0.93, 0.86, 0.78, 0.7, 0.62, 0.55]) {
      const fs = Math.max(10, fb * scale);
      const maxTextW = Math.min(area.w * (isNarr ? 0.62 : 0.54), area.w - fs * 2.0);
      const fit = fitText(ctx, e.text, maxTextW, fs, 4);
      const size = fit.size;
      const lines = fit.lines;
      const { textW, blockH } = measureLines(ctx, lines, size);
      const box0 = bubbleBox(type, textW, blockH, size);
      const bw = Math.max(box0.bw, size * 2.0);
      const bh = box0.bh;
      if (bw > area.w * 0.96 || bh > area.h * 0.94) continue;

      // 候选落点：3×3 粗网格 + 7×7 细网格 + 贴着说话人的几个位置
      const cands = [];
      const push = (cx, cy) => {
        // 贴着人放的候选：横向被格边挡住就往里推，而不是整条作废（否则人头靠边时气泡全被否掉）
        const x0 = area.x + bw / 2, x1 = area.x + area.w - bw / 2;
        const y0 = area.y + bh / 2, y1 = area.y + area.h - bh / 2;
        if (x1 < x0 || y1 < y0) return;
        const px = clampN(cx, x0, x1), py = clampN(cy, y0, y1);
        cands.push({ cx: px, cy: py, box: { x: px - bw / 2, y: py - bh / 2, w: bw, h: bh } });
      };
      const gxN = 7, gyN = 7;
      for (let iy = 0; iy < gyN; iy++) {
        for (let ix = 0; ix < gxN; ix++) {
          push(area.x + bw / 2 + (area.w - bw) * (ix / (gxN - 1)),
            area.y + bh / 2 + (area.h - bh) * (iy / (gyN - 1)));
        }
      }
      if (anchor && !isNarr) {
        // 围着说话人的头放一圈：头顶 / 斜上 / 左右肩侧。气泡永远挨着人，尾巴才短
        const hx = Math.min(cell.w * 0.14, area.w * 0.22);
        const hy = Math.min(cell.h * 0.13, area.h * 0.2);
        const rings = [
          [0, -(hy + bh / 2 + size * 0.35)],                       // 正上方
          [-hx * 1.1 - bw * 0.34, -(hy * 0.55 + bh * 0.34)],       // 左上
          [hx * 1.1 + bw * 0.34, -(hy * 0.55 + bh * 0.34)],        // 右上
          [-hx * 1.2 - bw * 0.52, bh * 0.1],                       // 左肩
          [hx * 1.2 + bw * 0.52, bh * 0.1],                        // 右肩
          [-hx - bw * 0.4, hy * 1.15 + bh * 0.5],                  // 左下
          [hx + bw * 0.4, hy * 1.15 + bh * 0.5],                   // 右下
        ];
        for (const [ox, oy] of rings) push(anchor.x + ox, anchor.y + oy);
      }

      let best = null;
      for (const c of cands) {
        const box = c.box;
        // ① 压脸 = 直接判死（留 12% 的容差给下巴/头发边缘）
        let faceHit = 0, worstFace = null;
        for (const f of blocked) {
          const fa = inter(box, f);
          if (fa > box.w * box.h * 0.004) { faceHit += fa; worstFace = f; }
        }
        if (faceHit > 0) continue;
        // ② 别叠在已经放好的气泡上
        let occ = 0;
        for (const o of occupied) occ += inter(box, o);
        if (occ > bw * bh * 0.06) continue;
        // ③ 尾巴不许从别人脸上划过去
        let tailHit = 0;
        if (anchor && !isNarr) {
          const edge = {
            x: c.cx + Math.sign(anchor.x - c.cx) * bw * 0.42,
            y: c.cy + Math.sign(anchor.y - c.cy) * bh * 0.42,
          };
          for (const f of blocked) if (segHits(edge, anchor, f)) tailHit += 1;
        }

        const busy = areaBusy(map, box, cell);
        if (busy > gate) continue;                                  // 硬门槛：不往"热闹"的地方压字
        let score = busy * 230
          + (occ / (bw * bh)) * 170
          + tailHit * 34;
        // 别贴着画框：气泡压线会显得廉价
        if (box.y < area.y + 5) score += 20;
        if (box.x < area.x + 5 || box.x + box.w > area.x + area.w - 5) score += 9;
        if (box.y + box.h > area.y + area.h - 5) score += 9;
        if (anchor && !isNarr) {
          const dx = Math.abs(c.cx - anchor.x) / Math.max(1, area.w);
          score += dx * 26 + (c.cy < anchor.y ? 0 : 12);
          const gap = (anchor.y - bh * 0.1 - (c.cy + bh / 2));        // 气泡底边到说话人头部的空隙
          if (gap < 0) score += 40;                                   // 压到眼睛高度，重罚
          else if (gap < size * 0.35) score += 10;                    // 贴太近会糊住额头
          else if (gap > area.h * 0.3) score += (gap / area.h - 0.3) * 60;  // 气泡被顶到画框上边，离头太远了
          const far = Math.hypot(c.cx - anchor.x, c.cy - anchor.y) / Math.max(1, area.h);
          if (far > 0.3) score += (far - 0.3) * 260;                   // 离人越远，尾巴越长越难看
        }
        if (!best || score < best.score) best = { ...c, score };
      }

      if (best) {
        const cand = { ...best, size, lines, bw, bh, anchor, type, cell };
        if (!fallback) fallback = cand;
        if (!pick || best.score < pick.score) pick = cand;
        if (best.score < 26) break;                                // 已经够干净
      }
    }
    if (pick) break;                                               // 当前安静度门槛已经找到落点
    }

    // 兜底：实在没地方，就把气泡顶到这一格最靠上的那张脸的上方（允许越过格线）
    if (!pick) {
      const fs = Math.max(10, fb * 0.62);
      const maxTextW = Math.min(area.w * 0.86, area.w - fs * 2);
      const fit = fitText(ctx, e.text, maxTextW, fs, 4);
      const { textW, blockH } = measureLines(ctx, fit.lines, fit.size);
      const box0 = bubbleBox(type, textW, blockH, fit.size);
      const bw = Math.max(box0.bw, fit.size * 2), bh = box0.bh;
      const headTop = blocked.length ? Math.min(...blocked.map(f => f.y)) : cell.y + cell.h * 0.12;
      const cx = clampN(anchor ? anchor.x : cell.x + cell.w / 2, cell.x + bw / 2, cell.x + cell.w - bw / 2);
      const cy = Math.min(headTop - bh / 2 - fit.size * 0.55, cell.y + cell.h - bh / 2);
      let fy = cy;
      let fbox = { x: cx - bw / 2, y: fy - bh / 2, w: bw, h: bh };
      // 兜底也要避脸：真没地方就把气泡整个挪到这一格最上面那张脸的上方（可以越出格线）
      let guard = 0;
      while (blocked.some(f => inter(fbox, f) > 0) && guard++ < 6) {
        fy -= bh * 0.35;
        fbox = { x: cx - bw / 2, y: fy - bh / 2, w: bw, h: bh };
      }
      pick = {
        cx, cy: fy, box: fbox,
        size: fit.size, lines: fit.lines, bw, bh, anchor, type, cell,
      };
    }

    // 气泡紧贴人头时把尾巴做出来：沿"人→气泡"方向再推开一点，尾巴才有长度和方向
    if (!isNarr && pick.anchor) {
      const dx = pick.cx - pick.anchor.x, dy = pick.cy - pick.anchor.y;
      const d = Math.hypot(dx, dy) || 1;
      // 让"气泡边缘"离嘴约一个字高，尾巴才是一根短而明确的指针，而不是一截断掉的尖刺
      const need = Math.max(pick.bw, pick.bh) * 0.15 + pick.size * 1.5;
      if (d < need) {
        const k = (need - d) / d;
        const nx = pick.cx + dx * k, ny = pick.cy + dy * k;
        const cx2 = clampN(nx, area.x + pick.bw / 2, area.x + area.w - pick.bw / 2);
        const cy2 = clampN(ny, area.y + pick.bh / 2, area.y + area.h - pick.bh / 2);
        const nb = { x: cx2 - pick.bw / 2, y: cy2 - pick.bh / 2, w: pick.bw, h: pick.bh };
        // 推开之后绝不能压到脸：宁可不推
        if (!blocked.some(f => inter(nb, f) > 0)) {
          pick.cx = cx2; pick.cy = cy2; pick.box = nb;
        }
      }
    }
    occupied.push(pick.box);
    out.push({
      ...e, type: pick.type, size: pick.size, lines: pick.lines,
      bw: pick.bw, bh: pick.bh, cx: pick.cx, cy: pick.cy, box: pick.box, cell,
      tail: isNarr || e.offscreen ? null : pick.anchor,
    });
  });
  return out;
}

/** 兜底排版：按条数竖向分带，两侧交错 */
function bandLayout(ctx, cell, inner, entries, baseFont) {
  const out = [];
  const n = entries.length;
  const bandH = inner.h / n;

  entries.forEach((e, i) => {
    const type = e.type || 'speech';
    const isNarr = type === 'narration';
    const band = { y: inner.y + i * bandH, h: bandH };
    const maxW = inner.w * (isNarr ? 0.94 : 0.78);

    let size = baseFont;
    let lines = [];
    for (; size > baseFont * 0.46; size -= 1) {
      ctx.font = `${size}px ${HAND_FONT}`;
      lines = wrapText(ctx, e.text, maxW);
      const bh = lines.length * size * 1.34 + size * (isNarr ? 0.8 : 1.2);
      if (bh <= band.h * 0.94 && lines.length <= 6) break;
    }
    const { textW, blockH } = measureLines(ctx, lines, size);
    const bx = bubbleBox(type, textW, blockH, size);
    const bw = Math.min(inner.w, bx.bw);
    const bh = Math.min(band.h, bx.bh);
    const left = isNarr ? true : i % 2 === 0;
    const x = left ? inner.x : inner.x + inner.w - bw;
    const y = band.y + (band.h - bh) / 2;
    const box = { x, y, w: bw, h: bh };
    out.push({
      ...e, type, size, lines, bw, bh,
      box, cx: x + bw / 2, cy: y + bh / 2, cell,
    });
  });
  return out;
}


/** 气泡带尾巴的整体路径：沿椭圆绕大半圈，留出开口，直接拉到尾巴尖再闭合 */
function bubbleTailPath(ctx, cx, cy, rx, ry, rng, ang, spread, tipLen, seg = 96) {
  const a1 = ang + spread;
  const a2 = ang - spread + Math.PI * 2;
  ctx.beginPath();
  for (let i = 0; i <= seg; i++) {
    const a = a1 + (a2 - a1) * (i / seg);
    const n = 1 + (rng() - .5) * (2.2 / Math.max(rx, ry));
    const x = cx + Math.cos(a) * rx * n;
    const y = cy + Math.sin(a) * ry * n;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  const ex = cx + Math.cos(ang) * rx * 0.99;
  const ey = cy + Math.sin(ang) * ry * 0.99;
  ctx.lineTo(ex + Math.cos(ang) * tipLen, ey + Math.sin(ang) * tipLen);
  ctx.closePath();
}

/* ---------- 绘制气泡 ---------- */

function drawBubble(ctx, b, { ink = '#241f1a', fill = '#fffdf6', inkW = 3, rng } = {}) {
  const { cx, cy, bw, bh, type, lines, size } = b;
  const rx = bw / 2, ry = bh / 2;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.fillStyle = fill;
  ctx.strokeStyle = ink;
  ctx.lineWidth = inkW;

  if (type === 'thought') {
    cloudPath(ctx, cx, cy, rx * .94, ry * .94, rng);
    ctx.fill();
    ctx.stroke();
    // 思考气泡的"小圆点串"：沿着指向说话人的方向排，离得近就不画，免得变成一颗孤零零的白点
    if (b.tail) {
      const ang = Math.atan2(b.tail.y - cy, b.tail.x - cx);
      const dist = Math.hypot(b.tail.x - cx, b.tail.y - cy);
      const reach = Math.max(rx, ry);
      if (dist > reach * 1.35) {
        const n = 2;
        for (let i = 1; i <= n; i++) {
          const t = i / n;
          const r = Math.min(rx * 0.2, size * 0.3) * (1.15 - t * 0.45);
          const px = cx + Math.cos(ang) * (reach * 0.94 + (dist - reach * 0.94) * t * 0.7);
          const py = cy + Math.sin(ang) * (reach * 0.94 + (dist - reach * 0.94) * t * 0.7);
          if (r < 2.2) continue;
          ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        }
      }
    }
  } else if (type === 'shout') {
    starburstPath(ctx, cx, cy, rx * 0.9, ry * 0.9, 13, rng);
    ctx.fill();
    ctx.stroke();
  } else {
    const tdist = b.tail ? Math.hypot(b.tail.x - cx, b.tail.y - cy) : 0;
    if (b.tail && tdist > Math.max(rx, ry) * 1.05) {
      // 尾巴和气泡是一整块：从气泡开口直接长出去，底面不留封口线
      const ang = Math.atan2(b.tail.y - cy, b.tail.x - cx);
      const tipLen = Math.min(clampN(tdist * 0.42, size * 0.85, size * 1.25), tdist - 2);
      bubbleTailPath(ctx, cx, cy, rx, ry, rng, ang, 0.26, tipLen);
      ctx.fill();
      ctx.stroke();
    } else {
      ellipsePath(ctx, cx, cy, rx, ry, rng, 2.2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // 文字
  ctx.fillStyle = ink;
  ctx.font = `${size}px ${HAND_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lineH = size * 1.34;
  const startY = cy - (lines.length - 1) * lineH / 2;
  lines.forEach((ln, i) => ctx.fillText(ln, cx, startY + i * lineH));
  ctx.restore();
}

function drawNarration(ctx, b, { ink = '#241f1a', inkW = 3, rng }) {
  const { box, lines, size } = b;
  ctx.save();
  ctx.fillStyle = 'rgba(255,253,246,.94)';
  ctx.strokeStyle = ink;
  ctx.lineWidth = inkW * 0.9;
  wobblyRect(ctx, box.x, box.y, box.w, box.h, rng, 1.4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.font = `${size}px ${HAND_FONT}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const lineH = size * 1.34;
  const startY = box.y + box.h / 2 - (lines.length - 1) * lineH / 2;
  const padX = size * 0.5;
  lines.forEach((ln, i) => ctx.fillText(ln, box.x + padX, startY + i * lineH));
  ctx.restore();
}

function drawSfx(ctx, entry, cell, { ink = '#241f1a', inkW = 3, rng, blocked = [], map = null }) {
  const text = (entry.text || '').replace(/[.．…。]{2,}/g, '').trim().slice(0, 4);
  if (!text) return;
  const size = Math.min(cell.w * 0.19, cell.h * 0.11, 128, (cell.w * 0.5) / Math.max(3, text.length) * 1.6);
  // 拟声字落点：几个位置里挑最不挤的，别压脸也别压在主体身上
  const half = { w: cell.w * 0.22, h: cell.h * 0.1 };
  const spots = [[0.72, 0.74], [0.26, 0.76], [0.74, 0.24], [0.26, 0.26], [0.5, 0.84], [0.5, 0.18]];
  let bestSpot = spots[0], bestScore = Infinity;
  spots.forEach(([sx, sy], i) => {
    const bx = cell.x + cell.w * sx, by = cell.y + cell.h * sy;
    const box = { x: bx - half.w, y: by - half.h, w: half.w * 2, h: half.h * 2 };
    let sc = i * 1.5;                                   // 右下角是漫画惯例
    for (const b of blocked) {
      const ox = Math.max(0, Math.min(box.x + box.w, b.x + b.w) - Math.max(box.x, b.x));
      const oy = Math.max(0, Math.min(box.y + box.h, b.y + b.h) - Math.max(box.y, b.y));
      sc += (ox * oy) / (box.w * box.h) * 400;
    }
    sc += areaBusy(map, box, cell) * 90;
    if (sc < bestScore) { bestScore = sc; bestSpot = [sx, sy]; }
  });
  const fx = bestSpot[0], fy = bestSpot[1];
  const x = cell.x + cell.w * fx + (rng() - .5) * cell.w * 0.04;
  const y = cell.y + cell.h * fy + (rng() - .5) * cell.h * 0.04;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cell.x + 2, cell.y + 2, cell.w - 4, cell.h - 4);
  ctx.clip();
  ctx.translate(x, y);
  ctx.rotate(-0.11 + rng() * 0.05);
  ctx.font = `${size}px ${HAND_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.26;
  ctx.strokeStyle = 'rgba(255,253,246,.92)';
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = ink;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/* ---------- 图像 ---------- */

function drawPlaceholder(ctx, rect, idx, bw) {
  ctx.save();
  ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
  ctx.fillStyle = bw ? '#efe9db' : '#f2ece0';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  // 斜向排线
  ctx.strokeStyle = 'rgba(36,31,26,.16)';
  ctx.lineWidth = 1.2;
  for (let i = -rect.h; i < rect.w; i += 14) {
    ctx.beginPath();
    ctx.moveTo(rect.x + i, rect.y);
    ctx.lineTo(rect.x + i + rect.h, rect.y + rect.h);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(36,31,26,.42)';
  ctx.font = `600 ${Math.round(rect.w * 0.11)}px ${HAND_FONT}`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('第 ' + idx + ' 格', rect.x + rect.w / 2, rect.y + rect.h * 0.46);
  ctx.font = `${Math.round(rect.w * 0.06)}px ${HAND_FONT}`;
  ctx.fillStyle = 'rgba(36,31,26,.32)';
  ctx.fillText('待出画', rect.x + rect.w / 2, rect.y + rect.h * 0.56);
  ctx.restore();
}

/** 裁切几何：有人脸时优先保住头，别把脑袋切掉 */
function coverGeom(img, rect, focus) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const scale = Math.max(rect.w / iw, rect.h / ih);
  const w = iw * scale, h = ih * scale;
  let dx = rect.x + (rect.w - w) / 2;
  // 没有定位信息时也略微偏上取景——人像/中景的头通常在画面上半部
  let dy = rect.y + (rect.h - h) * (h > rect.h + 1 ? 0.34 : 0.5);
  if (focus) {
    if (w > rect.w + 1) {
      dx = clampN(rect.x + rect.w * 0.5 - focus.x * w, rect.x + rect.w - w, rect.x);
    }
    if (h > rect.h + 1) {
      dy = clampN(rect.y + rect.h * 0.40 - focus.y * h, rect.y + rect.h - h, rect.y);
    }
  }
  return { dx, dy, w, h, scale };
}

function drawCover(ctx, img, rect, { bw = false, tone = 0.06, focus = null } = {}) {
  const { dx, dy, w, h } = coverGeom(img, rect, focus);
  ctx.save();
  ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
  if (bw) ctx.filter = 'grayscale(1) contrast(1.08)';
  ctx.drawImage(img, dx, dy, w, h);
  ctx.filter = 'none';
  // 纸感罩色，让各图融进同一张纸
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = `rgba(247,241,226,${tone})`;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.globalCompositeOperation = 'source-over';
  // 内阴影
  const g = ctx.createLinearGradient(rect.x, rect.y, rect.x, rect.y + rect.h);
  g.addColorStop(0, 'rgba(36,31,26,.06)');
  g.addColorStop(.35, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(36,31,26,.1)');
  ctx.fillStyle = g;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}


/* ---------- 漫画质感层：网点 / 集中线 / 速度线 ---------- */

let _tonePattern = null;
function tonePattern(ctx) {
  if (_tonePattern) return _tonePattern;
  const s = 6;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const c = cv.getContext('2d');
  c.fillStyle = '#000';
  c.beginPath();
  c.arc(s * 0.5, s * 0.5, s * 0.3, 0, Math.PI * 2);
  c.fill();
  _tonePattern = ctx.createPattern(cv, 'repeat');
  return _tonePattern;
}

/** 网点：印刷感的关键，暗部压一层细网点 */
function applyTone(ctx, rect, alpha = 0.1) {
  const pat = tonePattern(ctx);
  if (!pat) return;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = alpha;
  ctx.fillStyle = pat;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

/** 集中线：从画面边缘收向焦点。主体所在区域要抹掉，线不许压在脸上 */
function focusLines(ctx, rect, focus, { count = 108, inner = 0.2, alpha = 0.42, rng, clear = [] } = {}) {
  const W = Math.max(2, Math.ceil(rect.w));
  const H = Math.max(2, Math.ceil(rect.h));
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const cx = (focus ? focus.x : rect.x + rect.w / 2) - rect.x;
  const cy = (focus ? focus.y : rect.y + rect.h / 2) - rect.y;
  const innerR = Math.min(W, H) * inner;
  const maxR = Math.hypot(W, H) * 1.2;
  g.fillStyle = `rgba(28,24,20,${alpha})`;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + rng() * 0.02;
    const wd = 0.002 + rng() * 0.011;
    const r0 = innerR * (0.85 + rng() * 0.5);
    g.beginPath();
    g.moveTo(cx + Math.cos(ang - wd) * r0, cy + Math.sin(ang - wd) * r0);
    g.lineTo(cx + Math.cos(ang) * maxR, cy + Math.sin(ang) * maxR);
    g.lineTo(cx + Math.cos(ang + wd) * r0, cy + Math.sin(ang + wd) * r0);
    g.closePath();
    g.fill();
  }
  // 主体区（头 + 身体）擦干净，只留背景里的线
  g.globalCompositeOperation = 'destination-out';
  clear.forEach((z) => {
    const zx = z.x - rect.x, zy = z.y - rect.y;
    const rg = g.createRadialGradient(zx, zy + z.h * 0.1, Math.min(z.w, z.h) * 0.18, zx, zy + z.h * 0.1, Math.max(z.w, z.h) * 0.72);
    rg.addColorStop(0, 'rgba(0,0,0,1)');
    rg.addColorStop(0.62, 'rgba(0,0,0,.92)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.ellipse(zx, zy + z.h * 0.1, z.w * 0.72, z.h * 0.86, 0, 0, Math.PI * 2);
    g.fill();
    // 身体立柱也擦掉，别把人画成花边
    const bg2 = g.createLinearGradient(0, zy, 0, zy + z.h * 2.4);
    bg2.addColorStop(0, 'rgba(0,0,0,.95)');
    bg2.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = bg2;
    g.fillRect(zx - z.w * 0.5, zy, z.w, z.h * 2.4);
  });
  g.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
  ctx.drawImage(cv, rect.x, rect.y);
  ctx.restore();
}

/** 速度线：横向拖影，动作格用 */
function speedLines(ctx, rect, { count = 24, alpha = 0.3, rng, dir = 1 } = {}) {
  ctx.save();
  ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
  ctx.strokeStyle = `rgba(36,31,26,${alpha})`;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const y = rect.y + rng() * rect.h;
    const len = rect.w * (0.16 + rng() * 0.46);
    const room = Math.max(1, rect.w - len);
    const x0 = dir > 0 ? rect.x + rng() * room : rect.x + rect.w - len - rng() * room;
    ctx.lineWidth = 1 + rng() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x0 + len, y + (rng() - .5) * 5);
    ctx.stroke();
  }
  ctx.restore();
}


/** 分格路径：矩形直接画框，非矩形走 poly（斜切、切角） */
function cellPath(ctx, cell, rect) {
  ctx.beginPath();
  if (!cell.poly || !cell.poly.length) { ctx.rect(rect.x, rect.y, rect.w, rect.h); return; }
  cell.poly.forEach(([px, py], i) => {
    const x = rect.x + (px - cell.x) / cell.w * rect.w;
    const y = rect.y + (py - cell.y) / cell.h * rect.h;
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.closePath();
}


/** 细节插页：从本页某格的画面里再抠一块放大，压在角落——漫画最常用的强调手法 */
function drawInset(ctx, img, rect, focus, { inkW = 3, zoom = 2.1 } = {}) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const fx = focus ? focus.x : 0.5, fy = focus ? focus.y : 0.42;
  // 取一块比 inset 更小的原图区域（zoom 倍），再填满 inset
  const scale = Math.max(rect.w / iw, rect.h / ih) * zoom;
  const w = iw * scale, h = ih * scale;
  const dx = rect.x + rect.w / 2 - fx * w;
  const dy = rect.y + rect.h / 2 - fy * h;
  ctx.save();
  ctx.shadowColor = 'rgba(36,31,26,.28)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#fffdf6';
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  ctx.shadowColor = 'transparent';
  ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
  ctx.drawImage(img, dx, dy, w, h);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = '#241f1a';
  ctx.lineWidth = inkW;
  ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

/* ---------- 主渲染 ---------- */

/**
 * @param {object} o
 * @param {object} o.page    { cells, ratio, name, panelIds }
 * @param {array}  o.panels  该页分镜（按顺序）
 * @param {Map}    o.images  panelId -> HTMLImageElement
 */
export function renderPage({
  page, panels, images, width = 1240,
  bubbleFont = 24, inkWidth = 3.6, bw = false, gutter = 26, pageNo = 1, showNo = true,
  bleed = true, tone = true, fxLines = true,
}) {
  const W = width;
  const H = Math.round(width * (page.ratio || 1.5));
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');

  // 纸张
  ctx.fillStyle = '#fffdf6';
  ctx.fillRect(0, 0, W, H);

  // 竖向格缝窄（同时/连续），横向格缝宽（时间跨度）——漫画里"缝宽就是时间"
  const gx = gutter * 0.78;
  const gy = gutter * 1.28;
  const g = gx;
  // 页边距：留出装订白边，主格出血到纸边——漫画"破框"的基本手法
  const MX = Math.round(W * 0.026);
  const MY = Math.round(H * 0.022);
  const IX = W - MX * 2, IY = H - MY * 2;
  const pendingBubbles = [];
  let mainIdx = 0, mainArea = -1;
  page.cells.forEach((c, i) => {
    const a = c.w * c.h;
    if (a > mainArea) { mainArea = a; mainIdx = i; }
  });

  page.cells.forEach((cell, ci) => {
    const L = cell.x < 0.001, R = cell.x + cell.w > 0.999;
    const Tp = cell.y < 0.001, B = cell.y + cell.h > 0.999;
    const rect = {
      x: MX + cell.x * IX + (L ? 0 : gx / 2),
      y: MY + cell.y * IY + (Tp ? 0 : gy / 2),
      w: cell.w * IX - (L ? 0 : gx / 2) - (R ? 0 : gx / 2),
      h: cell.h * IY - (Tp ? 0 : gy / 2) - (B ? 0 : gy / 2),
    };
    if (bleed && ci === mainIdx) {
      if (L) { rect.w += MX; rect.x = 0; }
      if (Tp) { rect.h += MY; rect.y = 0; }
      if (R) rect.w += MX;
      if (B) rect.h += MY;
    }
    if (rect.w <= 4 || rect.h <= 4) return;
    const panel = panels[ci];
    const rng = mulberry32(1000 + ci * 37 + pageNo * 7);

    // 人脸是"原图相对坐标"，落到画布上必须过一遍裁切几何，否则气泡/特教会偏
    const toCanvas = (f) => {
      const gm = panel?._geom;
      const px = gm ? gm.dx + f.x * gm.w : rect.x + f.x * rect.w;
      const py = gm ? gm.dy + f.y * gm.h : rect.y + f.y * rect.h;
      return {
        x: clampN(px, rect.x + rect.w * 0.06, rect.x + rect.w * 0.94),
        y: clampN(py, rect.y + rect.h * 0.08, rect.y + rect.h * 0.92),
      };
    };

    ctx.save();
    cellPath(ctx, cell, rect);
    ctx.clip();

    const img = panel ? images.get(panel.id) : null;
    // 人脸均值当裁切焦点：短格里也不许把头切掉
    let focus = null;
    if (panel && panel.faces) {
      const fs2 = Object.values(panel.faces).filter(f => f && isFinite(f.x) && isFinite(f.y));
      if (fs2.length) {
        focus = {
          x: fs2.reduce((a, f) => a + f.x, 0) / fs2.length,
          y: fs2.reduce((a, f) => a + f.y, 0) / fs2.length,
        };
      }
    }
    if (panel && img) {
      const geom = coverGeom(img, { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, focus);
      panel._geom = geom;
      panel._map = detailMap(img, { x: rect.x, y: rect.y, w: rect.w, h: rect.h }, 18, 24, geom);
    }
    if (img && img.complete !== false && (img.naturalWidth || img.width)) {
      drawCover(ctx, img, rect, { bw, tone: bw ? 0.04 : 0.09, focus });
      if (tone) applyTone(ctx, rect, bw ? 0.16 : 0.1);
      // 情绪格：集中线；动作格：速度线；空镜：不加特效，留白呼吸
      const beat = panel.beat || '';
      const imp = Number(panel.importance) || 3;
      if (fxLines && (beat === 'turn' || imp >= 5)) {
        const fp = panel.faces && Object.values(panel.faces)[0];
        const clear = Object.values(panel.faces || {}).map(f => {
          const p2 = toCanvas(f);
          return { x: p2.x, y: p2.y - rect.h * 0.06, w: rect.w * 0.3, h: rect.h * 0.34 };
        });
        focusLines(ctx, rect, fp ? toCanvas(fp) : null,
          { rng, alpha: beat === 'turn' ? 0.44 : 0.3, count: 108, clear });
      } else if (fxLines && beat === 'action') {
        speedLines(ctx, rect, { rng, alpha: 0.28 });
      }
    } else {
      drawPlaceholder(ctx, rect, (panel?.index ?? ci + 1), bw);
    }
    ctx.restore();

    // 手绘描边（双线）
    ctx.save();
    ctx.strokeStyle = '#241f1a';
    ctx.lineWidth = inkWidth;
    ctx.lineJoin = 'round';
    if (cell.poly) {
      cellPath(ctx, cell, rect);
      ctx.stroke();
    } else {
      wobblyRect(ctx, rect.x, rect.y, rect.w, rect.h, rng, 1.1);
      ctx.stroke();
      ctx.globalAlpha = .45;
      ctx.lineWidth = Math.max(1, inkWidth * 0.45);
      wobblyRect(ctx, rect.x + 3.5, rect.y + 3.5, rect.w - 7, rect.h - 7, rng, 1.4);
      ctx.stroke();
    }
    ctx.restore();

    if (!panel) return;

    // 气泡：先画对白，最后画旁白（保证旁白可读）
    // 台词挂上说话人真实的头部坐标（看图定位得到），气泡与尾巴都按这个点走
    const faces = panel.faces || {};
    const stage = panel.stage || [];
    const entries = (panel.dialogue || []).filter(d => d.text).map((d) => {
      const f = faces[d.speaker];
      if (!f) return d;
      // 站位是剧本定的，优先信它；定位只用来微调高度和横向细节，防止模型认错人
      const st = stage.find(x => x.name === d.speaker);
      const sideX = st?.side === 'L' ? 0.27 : st?.side === 'R' ? 0.73 : null;
      const x = sideX === null ? f.x : (Math.abs(f.x - sideX) <= 0.22 ? f.x : sideX);
      const y = Math.min(0.46, Math.max(0.12, f.y));
      return {
        ...d,
        side: x < 0.5 ? 'L' : 'R',
        anchor: toCanvas({ x, y }),
      };
    });
    if (entries.length) {
      // 人脸禁区只框住"头"，不框肩膀——肩膀上面是可以放气泡的
      const blocked = Object.values(faces || {}).map(f => {
        const p2 = toCanvas(f);
        const w = rect.w * 0.26, h = rect.h * 0.3;
        return { x: p2.x - w / 2, y: p2.y - h * 0.6, w, h };
      });
      // 气泡不能在本格里立刻画：相邻格后画会把溢出格线的气泡盖掉。留到最后统一画
      pendingBubbles.push({ cell, rect, entries, blocked, panel, rng });
    }
  });

  // 第二遍：所有画面画完再放字，气泡跨格线也不会被下一页盖住
  for (const it of pendingBubbles) {
    const { cell, rect, entries, blocked, panel, rng } = it;
    const plan = planBubbles(ctx, rect, entries.filter(d => d.type !== 'sfx'), {
      baseFont: bubbleFont, map: panel._map || null, blocked,
    });
    plan.filter(b => b.type !== 'narration').forEach(b => drawBubble(ctx, b, { inkW: inkWidth, rng }));
    plan.filter(b => b.type === 'narration').forEach(b => drawNarration(ctx, b, { inkW: inkWidth, rng }));
    entries.filter(d => d.type === 'sfx').forEach(e => drawSfx(ctx, e, rect, { inkW: inkWidth, rng, blocked, map: panel._map || null }));
  }

  // 细节插页：叠在本页某个角上，一眼看出"这里要强调"
  const ins = INSETS[page.id];
  const insDlg = ins && panels[ins.index] ? (panels[ins.index].dialogue || []).filter(d => d.text).length : 0;
  if (ins && panels[ins.index] && !insDlg) {
    const pIns = panels[ins.index];
    const imgIns = images.get(pIns.id);
    if (imgIns && imgIns.naturalWidth) {
      const ir = {
        x: ins.x * W, y: ins.y * H, w: ins.w * W, h: ins.h * H,
      };
      const f = pIns.faces && Object.values(pIns.faces)[0];
      drawInset(ctx, imgIns, ir, f, { inkW: inkWidth });
    }
  }

  // 页码
  if (showNo) {
    ctx.save();
    ctx.fillStyle = 'rgba(36,31,26,.45)';
    ctx.font = `14px ${HAND_FONT}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`— ${pageNo} —`, W - 16, H - 8);
    ctx.restore();
  }
  return cv;
}

/** canvas → Blob */
export function pageToBlob(canvas, type = 'image/png', quality = 0.94) {
  return new Promise((ok, no) => {
    canvas.toBlob(b => (b ? ok(b) : no(new Error('导出失败（图片跨域被污染？可在设置里打开图片代理）'))), type, quality);
  });
}

export const __test = { planBubbles, wrapText };
