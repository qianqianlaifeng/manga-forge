/* ============================================================
   render.js —— 成页渲染：宫格 / 描边 / 气泡 / 旁白 / 拟声
   ============================================================ */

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

/* ---------- 气泡文字测算 ---------- */

function fitText(ctx, text, maxW, baseSize, maxLines = 5) {
  let size = baseSize;
  let lines = [];
  for (; size >= baseSize * 0.58; size -= 1) {
    ctx.font = `${size}px ${HAND_FONT}`;
    lines = wrapText(ctx, text, maxW);
    if (lines.length <= maxLines && lines.length * size * 1.32 <= maxW * 2.1) break;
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
 * 在格子内排布气泡：先放旁白，再放对白；挤不下就缩字号重试。
 */
function planBubbles(ctx, cell, entries, { baseFont = 24 } = {}) {
  const inner = {
    x: cell.x + cell.w * 0.045,
    y: cell.y + cell.h * 0.045,
    w: cell.w * 0.91,
    h: cell.h * 0.91,
  };
  const occupied = [];
  const out = [];

  const overlapArea = (a, b) => {
    const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
    const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
    return x * y;
  };
  const contains = (box, pt, pad = 0) =>
    pt.x > box.x - pad && pt.x < box.x + box.w + pad &&
    pt.y > box.y - pad && pt.y < box.y + box.h + pad;

  // 旁白先占位，对白后放（对白要贴着说话人，位置更挑）
  const ordered = [...entries]
    .sort((a, b) => (a.type === 'narration' ? 0 : 1) - (b.type === 'narration' ? 0 : 1))
    .slice(0, 4);

  ordered.forEach((e) => {
    const type = e.type || 'speech';
    const isNarr = type === 'narration';
    const side = (e.side === 'L' || e.side === 'R') ? e.side : '';
    // 说话人的脸：优先用看图定位到的真实坐标，没有就按站位估
    const anchor = e.anchor
      || (side === 'L' ? { x: cell.x + cell.w * 0.28, y: cell.y + cell.h * 0.3 }
        : side === 'R' ? { x: cell.x + cell.w * 0.72, y: cell.y + cell.h * 0.3 }
          : side === 'C' ? { x: cell.x + cell.w * 0.5, y: cell.y + cell.h * 0.3 } : null);
    const halfW = inner.w * 0.5;
    const onLeft = anchor ? anchor.x < cell.x + cell.w * 0.5 : side === 'L';
    const zone = anchor
      ? (onLeft ? { x: inner.x, w: halfW } : { x: inner.x + inner.w - halfW, w: halfW })
      : (side === 'L' ? { x: inner.x, w: halfW }
        : side === 'R' ? { x: inner.x + inner.w - halfW, w: halfW } : { x: inner.x, w: inner.w });

    let best = null;
    let fallback = null;

    for (const scale of [1, 0.92, 0.84, 0.76, 0.66]) {
      const fs = Math.max(10, baseFont * scale);
      const maxTextW = Math.min(zone.w * (isNarr ? 0.92 : 0.8), inner.w - fs * 1.6);
      const fit = fitText(ctx, e.text, maxTextW, fs, 4);
      const size = fit.size;
      const lines = fit.lines;
      const { textW, blockH } = measureLines(ctx, lines, size);
      const box0 = bubbleBox(type, textW, blockH, size);
      const bw = Math.max(box0.bw, size * 2.1);
      const bh = box0.bh;

      const cands = [];
      const add = (cx, cy) => cands.push({
        cx: clampN(cx, inner.x + bw / 2, inner.x + inner.w - bw / 2),
        cy: clampN(cy, inner.y + bh / 2, inner.y + inner.h - bh / 2),
      });
      if (side) {
        add(zone.x + bw / 2, inner.y + bh / 2);
        add(zone.x + zone.w - bw / 2, inner.y + bh / 2);
        add(zone.x + bw / 2, inner.y + inner.h - bh / 2);
        add(zone.x + zone.w - bw / 2, inner.y + inner.h - bh / 2);
        add(zone.x + zone.w / 2, inner.y + bh / 2);
      } else {
        add(inner.x + bw / 2, inner.y + bh / 2);
        add(inner.x + inner.w - bw / 2, inner.y + bh / 2);
        add(inner.x + inner.w / 2, inner.y + bh / 2);
      }

      let pick = null;
      cands.forEach((c) => {
        const box = { x: c.cx - bw / 2, y: c.cy - bh / 2, w: bw, h: bh };
        let overlap = 0;
        for (const o of occupied) overlap += overlapArea(box, o);
        let score = (overlap / (bw * bh)) * 130;
        if (anchor) {
          if (contains(box, anchor, size * 0.45)) score += 55;          // 别糊住说话人的脸
          score += (Math.abs(c.cx - anchor.x) / inner.w) * 8;           // 贴着说话人那一侧
        } else {
          score += (c.cy - inner.y) / inner.h * 3;
        }
        if (!pick || score < pick.score) pick = { ...c, box, score, overlap };
      });
      if (!pick) continue;

      const cand = { ...pick, size, lines, bw, bh, anchor };
      if (!fallback) fallback = cand;
      if (box0.bw > inner.w * 0.94 || box0.bh > inner.h * 0.9) continue;
      if (!best || cand.score < best.score) best = cand;
      if (cand.score < 20) break;                                        // 已经够干净就不必再缩
    }

    const pick = best || fallback;
    if (!pick) return;
    occupied.push(pick.box);
    out.push({
      ...e, type, size: pick.size, lines: pick.lines,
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
    // 小气泡串
    if (b.tail) {
      const dir = cy > b.cell.y + b.cell.h / 2 ? -1 : 1;
      for (let i = 1; i <= 2; i++) {
        const r = (rx * 0.16) / i + 2;
        const px = cx + rx * 0.15 * i * (i % 2 ? -1 : 1) * -1;
        const py = cy + dir * (ry + i * (rx * 0.17));
        ctx.beginPath(); ctx.arc(px, py, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
    }
  } else if (type === 'shout') {
    starburstPath(ctx, cx, cy, rx * 0.9, ry * 0.9, 13, rng);
    ctx.fill();
    ctx.stroke();
  } else {
    if (b.tail) {
      // 尾巴和气泡是一整块：从气泡开口直接长出去，底面不留封口线
      const ang = Math.atan2(b.tail.y - cy, b.tail.x - cx);
      const dist = Math.hypot(b.tail.x - cx, b.tail.y - cy);
      const tipLen = Math.min(size * 3.2, Math.max(size * 1.5, dist * 0.55));
      bubbleTailPath(ctx, cx, cy, rx, ry, rng, ang, 0.155, tipLen);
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

function drawSfx(ctx, entry, cell, { ink = '#241f1a', inkW = 3, rng }) {
  const text = (entry.text || '').replace(/[.．…。]{2,}/g, '').trim().slice(0, 4);
  if (!text) return;
  const size = Math.min(cell.w * 0.19, cell.h * 0.11, 128, (cell.w * 0.5) / Math.max(3, text.length) * 1.6);
  const x = cell.x + cell.w * 0.7 + (rng() - .5) * cell.w * 0.06;
  const y = cell.y + cell.h * 0.72 + (rng() - .5) * cell.h * 0.05;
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

function drawCover(ctx, img, rect, { bw = false, tone = 0.06 } = {}) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  const scale = Math.max(rect.w / iw, rect.h / ih);
  const w = iw * scale, h = ih * scale;
  const dx = rect.x + (rect.w - w) / 2;
  const dy = rect.y + (rect.h - h) / 2;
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

  const g = gutter;

  page.cells.forEach((cell, ci) => {
    const rect = {
      x: cell.x * W + g / 2,
      y: cell.y * H + g / 2,
      w: cell.w * W - g,
      h: cell.h * H - g,
    };
    if (rect.w <= 4 || rect.h <= 4) return;
    const panel = panels[ci];
    const rng = mulberry32(1000 + ci * 37 + pageNo * 7);

    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();

    const img = panel ? images.get(panel.id) : null;
    if (img && img.complete !== false && (img.naturalWidth || img.width)) {
      drawCover(ctx, img, rect, { bw, tone: bw ? 0.04 : 0.09 });
    } else {
      drawPlaceholder(ctx, rect, (panel?.index ?? ci + 1), bw);
    }
    ctx.restore();

    // 手绘描边（双线）
    ctx.save();
    ctx.strokeStyle = '#241f1a';
    ctx.lineWidth = inkWidth;
    ctx.lineJoin = 'round';
    wobblyRect(ctx, rect.x, rect.y, rect.w, rect.h, rng, 1.1);
    ctx.stroke();
    ctx.globalAlpha = .45;
    ctx.lineWidth = Math.max(1, inkWidth * 0.45);
    wobblyRect(ctx, rect.x + 3.5, rect.y + 3.5, rect.w - 7, rect.h - 7, rng, 1.4);
    ctx.stroke();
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
        anchor: { x: rect.x + x * rect.w, y: rect.y + y * rect.h },
      };
    });
    if (entries.length) {
      const plan = planBubbles(ctx, rect, entries.filter(d => d.type !== 'sfx'), { baseFont: bubbleFont });
      plan.filter(b => b.type !== 'narration').forEach(b => drawBubble(ctx, b, { inkW: inkWidth, rng }));
      plan.filter(b => b.type === 'narration').forEach(b => drawNarration(ctx, b, { inkW: inkWidth, rng }));
      entries.filter(d => d.type === 'sfx').forEach(e => drawSfx(ctx, e, rect, { inkW: inkWidth, rng }));
    }
  });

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
