/* ============================================================
   demo.js —— 离线占位画：不用接口也能看到完整排版效果
   按景别生成不同的构图（远景 / 中景 / 特写），保持"同一个人"的轮廓特征
   ============================================================ */

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0);
}
function rngFrom(seed) {
  let a = seed;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

const INK = '#221e1a';
const PAPER = '#f7f2e6';

export function makeDemoImage(panel, { bw = false, w = 820, h = 1120 } = {}) {
  const seed = hash(panel.id + '|' + panel.action + '|' + panel.shot + '|' + panel.index);
  const rnd = rngFrom(seed);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');

  const shot = panel.shot || '中景';
  const isWide = /大远景|远景|全景/.test(shot);
  const isClose = /特写/.test(shot);

  // 纸张底色（带一点暖灰）
  ctx.fillStyle = bw ? PAPER : '#f6f1e6';
  ctx.fillRect(0, 0, w, h);

  if (isWide) drawWide(ctx, w, h, rnd, bw);
  else if (isClose) drawClose(ctx, w, h, rnd, bw);
  else drawMedium(ctx, w, h, rnd, bw, panel);

  // 纸张颗粒
  ctx.save();
  ctx.globalAlpha = .05;
  for (let i = 0; i < 1600; i++) {
    ctx.fillStyle = rnd() > .5 ? '#000' : '#fff';
    ctx.fillRect(rnd() * w, rnd() * h, 1.5, 1.5);
  }
  ctx.restore();

  // 角落标记，提示这是占位稿
  ctx.save();
  ctx.globalAlpha = .3;
  ctx.fillStyle = INK;
  ctx.font = `16px sans-serif`;
  ctx.textAlign = 'right';
  ctx.fillText('DEMO SKETCH', w - 16, h - 14);
  ctx.restore();

  return cv.toDataURL('image/jpeg', 0.86);
}

/* ---------------- 共用部件 ---------------- */

function tone(ctx, w, h, from, to, bw) {
  const g = ctx.createLinearGradient(0, 0, w * .3, h);
  if (bw) { g.addColorStop(0, '#faf6ec'); g.addColorStop(.6, '#e6dfd0'); g.addColorStop(1, '#cfc6b4'); }
  else { g.addColorStop(0, from); g.addColorStop(.6, to); g.addColorStop(1, '#cfc6b4'); }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function hatch(ctx, x, y, wid, hei, rnd, alpha = .22, gap = 9) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, wid, hei); ctx.clip();
  ctx.strokeStyle = INK;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1.4;
  for (let i = -hei; i < wid; i += gap) {
    ctx.beginPath();
    ctx.moveTo(x + i, y);
    ctx.lineTo(x + i + hei, y + hei);
    ctx.stroke();
  }
  ctx.restore();
}

function dots(ctx, x, y, wid, hei, rnd, alpha = .18) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, wid, hei); ctx.clip();
  ctx.fillStyle = INK;
  ctx.globalAlpha = alpha;
  for (let i = 0; i < wid * hei / 90; i++) {
    const px = x + rnd() * wid, py = y + rnd() * hei;
    ctx.beginPath(); ctx.arc(px, py, .9 + rnd() * 1.2, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function skyline(ctx, w, h, baseY, rnd, alpha = .3, scale = 1) {
  ctx.save();
  ctx.fillStyle = INK;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(0, baseY);
  let x = 0;
  while (x < w) {
    const bw2 = (30 + rnd() * 90) * scale;
    const bh = (40 + rnd() * 180) * scale;
    ctx.lineTo(x, baseY - bh);
    ctx.lineTo(x + bw2, baseY - bh);
    // 屋顶小起伏
    if (rnd() > .6) {
      ctx.lineTo(x + bw2 * .5, baseY - bh - 14 * scale);
      ctx.lineTo(x + bw2, baseY - bh);
    }
    x += bw2;
  }
  ctx.lineTo(w, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function figure(ctx, x, groundY, s, rnd, { coat = true, facing = 1 } = {}) {
  ctx.save();
  ctx.translate(x, groundY);

  // 落地投影
  ctx.save();
  ctx.globalAlpha = .12;
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(0, 0, s * .34, s * .05, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = INK;
  ctx.strokeStyle = INK;
  ctx.lineCap = 'round';

  // 腿
  ctx.lineWidth = s * .085;
  ctx.beginPath();
  ctx.moveTo(-s * .055, -s * .1); ctx.lineTo(-s * .09, s * .01);
  ctx.moveTo(s * .055, -s * .1); ctx.lineTo(s * .095, s * .01);
  ctx.stroke();

  // 躯干 + 衣摆
  ctx.beginPath();
  ctx.moveTo(-s * .17, -s * .74);
  ctx.quadraticCurveTo(-s * .21, -s * .58, -s * .24, -s * .34);
  ctx.quadraticCurveTo(-s * .3, -s * .16, -s * .27, s * .01);
  ctx.lineTo(s * .27, s * .01);
  ctx.quadraticCurveTo(s * .3, -s * .16, s * .24, -s * .34);
  ctx.quadraticCurveTo(s * .21, -s * .58, s * .17, -s * .74);
  ctx.closePath();
  ctx.fill();

  // 肩线 / 衣领（用纸色挑出来，避免一团黑）
  ctx.save();
  ctx.strokeStyle = 'rgba(247,242,230,.72)';
  ctx.lineWidth = s * .018;
  ctx.beginPath();
  ctx.moveTo(-s * .15, -s * .7);
  ctx.lineTo(0, -s * .56);
  ctx.lineTo(s * .15, -s * .7);
  ctx.stroke();
  // 腰带
  ctx.globalAlpha = .55;
  ctx.lineWidth = s * .04;
  ctx.beginPath();
  ctx.moveTo(-s * .235, -s * .3);
  ctx.quadraticCurveTo(0, -s * .27, s * .235, -s * .3);
  ctx.stroke();
  // 衣褶
  ctx.globalAlpha = .35;
  ctx.lineWidth = s * .012;
  for (let i = 0; i < 3; i++) {
    const ox = (rnd() - .5) * s * .3;
    ctx.beginPath();
    ctx.moveTo(ox, -s * .26);
    ctx.quadraticCurveTo(ox + (rnd() - .5) * s * .08, -s * .12, ox + (rnd() - .5) * s * .06, -s * .02);
    ctx.stroke();
  }
  ctx.restore();

  // 头
  ctx.beginPath();
  ctx.arc(0, -s * .855, s * .135, 0, Math.PI * 2);
  ctx.fill();
  // 头发（带一点发髻/披发，看随机）
  ctx.beginPath();
  ctx.arc(0, -s * .885, s * .152, Math.PI * 1.0, Math.PI * 2.0);
  ctx.fill();
  if (rnd() > .5) {
    ctx.beginPath();
    ctx.ellipse(s * .02 * facing, -s * 1.0, s * .045, s * .05, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(-s * .14, -s * .88);
    ctx.quadraticCurveTo(-s * .19, -s * .74, -s * .1, -s * .66);
    ctx.lineTo(-s * .05, -s * .8);
    ctx.closePath();
    ctx.fill();
  }

  // 手臂
  ctx.lineWidth = s * .068;
  ctx.beginPath();
  ctx.moveTo(-s * .13 * facing, -s * .68);
  ctx.quadraticCurveTo(-s * .26 * facing, -s * .54, -s * .3 * facing, -s * .36);
  ctx.stroke();
  ctx.restore();
}

function drawWide(ctx, w, h, rnd, bw) {
  const skyH = h * (.42 + rnd() * .12);
  tone(ctx, w, h, '#e8e4d8', '#d9d3c4', bw);
  // 天空留白 + 云/月
  ctx.save();
  ctx.globalAlpha = .13;
  ctx.fillStyle = INK;
  for (let i = 0; i < 3; i++) {
    const cx = rnd() * w, cy = rnd() * skyH * .6 + 20, r = 40 + rnd() * 80;
    ctx.beginPath(); ctx.ellipse(cx, cy, r * 1.8, r * .45, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  // 月亮
  if (rnd() > .5) {
    ctx.save();
    ctx.globalAlpha = .18; ctx.fillStyle = INK;
    ctx.beginPath(); ctx.arc(w * (.72 + rnd() * .15), skyH * .38, h * .045, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  // 远山
  ctx.save();
  ctx.globalAlpha = .18; ctx.fillStyle = INK;
  ctx.beginPath(); ctx.moveTo(0, skyH + 40);
  for (let x = 0; x <= w; x += 60) ctx.lineTo(x, skyH + 40 - Math.abs(Math.sin(x * .01 + rnd())) * h * .1);
  ctx.lineTo(w, skyH + 120); ctx.lineTo(0, skyH + 120); ctx.closePath(); ctx.fill();
  ctx.restore();
  // 城郭剪影
  skyline(ctx, w, h, skyH + h * .22, rnd, .32, .9);
  // 前景地面
  ctx.save();
  ctx.fillStyle = bw ? 'rgba(34,30,26,.10)' : 'rgba(34,30,26,.12)';
  ctx.fillRect(0, h * .82, w, h * .18);
  ctx.restore();
  hatch(ctx, 0, h * .83, w, h * .17, rnd, .16, 12);
  // 极小的人影
  const n = 1 + Math.floor(rnd() * 2);
  for (let i = 0; i < n; i++) {
    figure(ctx, w * (.2 + rnd() * .6), h * (.84 + rnd() * .06), h * .05, rnd, { facing: rnd() > .5 ? 1 : -1 });
  }
  // 雪
  ctx.save(); ctx.globalAlpha = .5; ctx.fillStyle = '#fff';
  for (let i = 0; i < 220; i++) {
    const r = .8 + rnd() * 2;
    ctx.beginPath(); ctx.arc(rnd() * w, rnd() * h, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function drawMedium(ctx, w, h, rnd, bw, panel) {
  const groundY = h * (.9 + rnd() * .04);
  tone(ctx, w, h, '#ece7da', '#d6cfbf', bw);
  // 背景墙面 / 街景
  if (rnd() > .45) {
    skyline(ctx, w, h, h * .58, rnd, .2, 1.1);
    ctx.save();
    ctx.fillStyle = 'rgba(34,30,26,.08)';
    ctx.fillRect(0, h * .58, w, h * .42);
    ctx.restore();
  } else {
    // 室内：门框与窗
    ctx.save();
    ctx.globalAlpha = .16; ctx.fillStyle = INK;
    ctx.fillRect(w * .06, h * .18, w * .2, h * .72);
    ctx.globalAlpha = .1;
    ctx.fillRect(w * .66, h * .16, w * .24, h * .34);
    ctx.restore();
    // 窗光
    ctx.save();
    const g2 = ctx.createLinearGradient(w * .66, 0, w * .95, h * .6);
    g2.addColorStop(0, 'rgba(255,250,235,.55)');
    g2.addColorStop(1, 'rgba(255,250,235,0)');
    ctx.fillStyle = g2; ctx.fillRect(w * .5, 0, w * .5, h * .8);
    ctx.restore();
  }
  hatch(ctx, 0, groundY - h * .02, w, h * .12, rnd, .14, 11);

  // 主人物
  const s = h * (.4 + rnd() * .08);
  const fx = /左/.test(panel.action || '') ? w * .34 : w * .62;
  figure(ctx, fx, groundY, s, rnd, { facing: fx > w / 2 ? -1 : 1 });

  // 第二个人（对峙感）
  if (rnd() > .62) {
    const s2 = s * (.78 + rnd() * .28);
    const x2 = fx > w / 2 ? w * (.16 + rnd() * .1) : w * (.74 + rnd() * .1);
    figure(ctx, x2, groundY + s * (.02 + rnd() * .05), s2, rnd, { facing: fx > w / 2 ? 1 : -1 });
  }

  // 侧逆光
  ctx.save();
  const lg = ctx.createLinearGradient(w, 0, 0, h);
  lg.addColorStop(0, 'rgba(255,252,240,.4)');
  lg.addColorStop(.5, 'rgba(255,252,240,0)');
  ctx.fillStyle = lg; ctx.fillRect(0, 0, w, h);
  ctx.restore();

  dots(ctx, 0, h * .62, w, h * .38, rnd, .1);
}

function drawClose(ctx, w, h, rnd, bw) {
  tone(ctx, w, h, '#efeade', '#ddd5c4', bw);
  const cx = w * (.44 + rnd() * .12);
  const cy = h * (.48 + rnd() * .06);
  const r = h * (.26 + rnd() * .05);

  // 头发/帽檐大形
  ctx.save();
  ctx.fillStyle = INK;
  ctx.globalAlpha = .92;
  ctx.beginPath();
  ctx.ellipse(cx, cy - r * .22, r * 1.12, r * 1.05, rnd() * .1 - .05, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 脸（纸色）
  ctx.save();
  ctx.fillStyle = bw ? PAPER : '#f3ecdd';
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * .74, r * .92, 0, 0, Math.PI * 2);
  ctx.fill();
  // 下颌线
  ctx.strokeStyle = INK; ctx.lineWidth = 2.2; ctx.globalAlpha = .75;
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * .74, r * .92, 0, Math.PI * .15, Math.PI * .85);
  ctx.stroke();
  ctx.restore();

  // 眼睛（一只被银箔/眼罩遮住，形成记忆点）
  ctx.save();
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(cx - r * .3, cy - r * .04, r * .1, r * .055, -.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(cx + r * .3, cy - r * .04, r * .1, r * .055, .12, 0, Math.PI * 2);
  ctx.fill();
  // 眉
  ctx.strokeStyle = INK; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(cx - r * .42, cy - r * .18); ctx.lineTo(cx - r * .16, cy - r * .21); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx + r * .16, cy - r * .21); ctx.lineTo(cx + r * .42, cy - r * .18); ctx.stroke();
  // 鼻、唇
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(cx, cy + r * .06); ctx.lineTo(cx - r * .03, cy + r * .2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - r * .12, cy + r * .34); ctx.lineTo(cx + r * .12, cy + r * .34); ctx.stroke();
  ctx.restore();

  // 银箔/眼罩
  if (rnd() > .5) {
    ctx.save();
    ctx.fillStyle = 'rgba(210,208,200,.9)';
    ctx.strokeStyle = INK; ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(cx + r * .3, cy - r * .04, r * .17, r * .1, .12, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // 发丝
  ctx.save();
  ctx.strokeStyle = INK; ctx.globalAlpha = .5; ctx.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    const ax = cx - r + rnd() * r * 2;
    ctx.beginPath();
    ctx.moveTo(ax, cy - r * .9);
    ctx.quadraticCurveTo(ax + (rnd() - .5) * 40, cy - r * .4, ax + (rnd() - .5) * 60, cy + r * .2);
    ctx.stroke();
  }
  ctx.restore();

  // 网点阴影
  dots(ctx, 0, h * .68, w, h * .32, rnd, .12);
  ctx.save();
  ctx.globalAlpha = .1; ctx.fillStyle = INK;
  ctx.fillRect(0, 0, w, h * .1);
  ctx.restore();
}
