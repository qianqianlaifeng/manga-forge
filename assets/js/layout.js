/* ============================================================
   layout.js —— 宫格版式库 + 自动构图匹配（DP）
   ============================================================ */

/** 归一化坐标：x/y/w/h 均为 0~1，顺序即阅读顺序 */
const T = (id, name, cells, opt = {}) => ({
  id, name,
  cells: cells.map(([x, y, w, h]) => ({ x, y, w, h })),
  ratio: opt.ratio || 1.5,          // 高 / 宽
  tags: opt.tags || [],
});

/** 网格版式：所有分格边线都落在同一套列/行网格上，页面上没有"差一点点"的错位 */
const cum = (arr) => {
  const t = arr.reduce((a, b) => a + b, 0);
  const out = [0];
  for (let i = 0; i < arr.length; i++) out.push(out[i] + arr[i] / t);
  return out;
};
const G = (id, name, cols, rows, cells, opt = {}) => {
  const X = cum(cols), Y = cum(rows);
  return {
    id, name,
    cells: cells.map(([c, r, cs = 1, rs = 1]) => ({
      x: X[c], y: Y[r], w: X[c + cs] - X[c], h: Y[r + rs] - Y[r],
    })),
    ratio: opt.ratio || 1.5,
    tags: opt.tags || [],
  };
};

export const TEMPLATES = [
  /* 1 格 */
  G('s1', '整页大格', [1], [1], [[0, 0, 1, 1]], { tags: ['高潮', '跨页'] }),

  /* 2 格 */
  G('s2h', '上宽下窄', [1], [3, 2], [[0, 0, 1, 1], [0, 1, 1, 1]], { tags: ['对白', '开场'] }),
  G('s2v', '左右对峙', [1, 1], [1], [[0, 0, 1, 1], [1, 0, 1, 1]], { tags: ['对峙'] }),
  G('s2w', '宽幅·压底', [1], [2, 7], [[0, 0, 1, 1], [0, 1, 1, 1]], { tags: ['空镜', '电影感'] }),
  G('s2s', '竖条特写', [7, 3], [1], [[0, 0, 1, 1], [1, 0, 1, 1]], { tags: ['特写', 'sliver'] }),

  /* 3 格 */
  G('s3t', '上大下双', [1, 1], [2, 1], [[0, 0, 2, 1], [0, 1, 1, 1], [1, 1, 1, 1]], { tags: ['主视觉'] }),
  G('s3u', '上双下大', [1, 1], [1, 2], [[0, 0, 1, 1], [1, 0, 1, 1], [0, 1, 2, 1]], { tags: ['主视觉'] }),
  G('s3b', '三条横割', [1], [1, 1, 1], [[0, 0, 1, 1], [0, 1, 1, 1], [0, 2, 1, 1]], { tags: ['对白'] }),
  G('s3l', '左大右双', [2, 1], [1, 1], [[0, 0, 1, 2], [1, 0, 1, 1], [1, 1, 1, 1]], { tags: ['竖构图'] }),
  G('s3v', '左窄右二', [2, 3], [1, 1], [[0, 0, 1, 2], [1, 0, 1, 1], [1, 1, 1, 1]], { tags: ['竖构图'] }),

  /* 4 格 */
  G('s4g', '四宫格', [1, 1], [1, 1], [[0, 0], [1, 0], [0, 1], [1, 1]], { tags: ['均匀'] }),
  G('s4m', '一大两中一小', [1, 1], [3, 2, 2], [[0, 0, 2, 1], [0, 1], [1, 1], [0, 2, 2, 1]], { tags: ['节奏'] }),
  G('s4f', '左大右三', [2, 1], [1, 1, 1], [[0, 0, 1, 3], [1, 0], [1, 1], [1, 2]], { tags: ['主视觉'] }),
  G('s4x', '一大三小错落', [1, 1], [3, 2, 2], [[0, 0, 2, 1], [0, 1, 1, 2], [1, 1], [1, 2]], { tags: ['层次', '非对称'] }),
  G('s4r', '建立·细条·压轴', [1, 1], [4, 1, 4], [[0, 0, 2, 1], [0, 1], [1, 1], [0, 2, 2, 1]], { tags: ['节奏', '层次'] }),

  /* 5 格 */
  G('s5a', '一横四格', [1, 1], [3, 2, 2], [[0, 0, 2, 1], [0, 1], [1, 1], [0, 2], [1, 2]], { tags: ['推进'] }),
  G('s5b', '双人开场压底', [1, 1], [2, 2, 3], [[0, 0], [1, 0], [0, 1, 1, 2], [1, 1], [1, 2]], { tags: ['收尾'] }),
  G('s5r', '主格·细格·中格', [1, 1], [4, 1, 4], [[0, 0, 2, 1], [0, 1], [1, 1], [0, 2], [1, 2]], { tags: ['节奏', '层次'] }),

  /* 6 格 */
  G('s6g', '三行两列', [1, 1], [1, 1, 1], [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]], { tags: ['对话密集', '均匀'] }),
  G('s6s', '六格宽窄交替', [1, 1], [3, 2, 3, 2], [[0, 0], [1, 0], [0, 1, 2, 1], [0, 2], [1, 2], [0, 3, 2, 1]], { tags: ['阶梯', '层次'] }),
  G('s6m', '主格·两行·收尾', [1, 1], [3, 2, 2, 2], [[0, 0, 2, 1], [0, 1], [1, 1], [0, 2], [1, 2], [0, 3, 2, 1]], { tags: ['叙事'] }),
];

// 重叠小格（inset）：先画大格，再把小格叠在角落上——漫画里用来做"细节插页"
export const INSETS = {
  s2h: { index: 1, x: .04, y: .06, w: .3, h: .26 },
  s3t: { index: 1, x: .06, y: .66, w: .26, h: .24 },
  s4r: { index: 3, x: .72, y: .02, w: .24, h: .2 },
};

/* ---------------- 非矩形分格：斜切只用在"动起来"的页 ---------------- */
const P = (id, name, polys, opt = {}) => {
  const cells = polys.map((poly) => {
    const xs = poly.map(p => p[0]), ys = poly.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y, poly };
  });
  return { id, name, cells, ratio: opt.ratio || 1.5, tags: opt.tags || [], shaped: true };
};

TEMPLATES.push(
  P('s2d', '斜切二分', [
    [[0, 0], [1, 0], [1, .44], [0, .56]],
    [[0, .56], [1, .44], [1, 1], [0, 1]],
  ], { tags: ['对峙', '张力'] }),
  P('s4p', '四格·切角', [
    [[0, 0], [.5, 0], [.5, .48], [0, .52]],
    [[.5, 0], [1, 0], [1, .52], [.5, .48]],
    [[0, .52], [.5, .48], [.5, 1], [0, 1]],
    [[.5, .48], [1, .52], [1, 1], [.5, 1]],
  ], { tags: ['节奏', '变格'] }),
  P('s5c', '五格·斜切中段', [
    [[0, 0], [1, 0], [1, .32], [0, .36]],
    [[0, .36], [.48, .32], [.44, .66], [0, .66]],
    [[.48, .32], [1, .32], [1, .66], [.44, .66]],
    [[0, .66], [1, .66], [1, .84], [0, .84]],
    [[0, .84], [1, .84], [1, 1], [0, 1]],
  ], { tags: ['推进', '变格'] }),
);

export const byId = (id) => TEMPLATES.find(t => t.id === id);

export function templatesFor(n, format = 'page') {
  if (format === 'webtoon') return [{ id: 'w-auto', name: '条漫自动', dynamic: true, cells: [], ratio: 1 }];
  return TEMPLATES.filter(t => t.cells.length === n);
}

/* ---------------- 权重 ---------------- */

export function panelWeight(p) {
  const dlgChars = (p.dialogue || []).reduce((s, d) => s + (d.text || '').length, 0);
  const imp = Number(p.importance) || 3;
  const shotBoost = /大远景|特写|大特写/.test(p.shot || '') ? 0.5 : 0;
  // 情节权重：反转/爆发要吃面积，交代性空镜可以小
  const beatBoost = { turn: 4.2, action: 2.2, emotion: .6, dialogue: 0, scene: -.8 }[p.beat] ?? 0;
  return Math.max(1, imp * 2.2 + Math.min(dlgChars / 16, 3.4) + shotBoost + beatBoost);
}

/**
 * 情节 → 版式偏好
 * 对话连打要平均切分好放气泡；转折/爆发要大格；空镜要宽幅；情绪要留白。
 */
function beatCost(group, t) {
  const beats = group.map(p => p.beat || '');
  const has = (b) => beats.includes(b);
  const areas = t.cells.map(c => c.w * c.h);
  const maxA = Math.max(...areas);
  const minA = Math.min(...areas);
  const even = 1 - (maxA - minA);                 // 1 = 每格一样大
  const wide = Math.max(...t.cells.map(c => c.w / c.h));
  let c = 0;

  if (has('turn')) c += (1 - even) * -9 + (maxA >= .55 ? -6 : 1.5);
  if (has('action')) c += wide > 2.0 ? -3.4 : 1.2;
  if (has('dialogue') && !has('turn')) c += (1 - even) * 5.5 + (beats.length >= 4 ? -1.5 : 0);
  if (beats.length && beats.every(b => b === 'scene')) c += wide > 2.6 ? -5 : 2.4;
  if (has('emotion')) c += maxA > .4 ? -2 : (maxA < .22 ? 1.6 : 0);
  if (beats.length >= 6) c += 1.2;
  return c;
}

/* ---------------- 条漫动态版式 ---------------- */

function webtoonLayout(panels) {
  const raw = panels.map(p => {
    const imp = Number(p.importance) || 3;
    const dlg = (p.dialogue || []).reduce((s, d) => s + (d.text || '').length, 0);
    return 0.78 + imp * 0.17 + Math.min(dlg / 26, 0.55);
  });
  const sum = raw.reduce((a, b) => a + b, 0);
  let y = 0;
  const cells = raw.map(h => {
    const cell = { x: 0, y: y / sum, w: 1, h: h / sum };
    y += h;
    return cell;
  });
  // 条漫：宽度为 1，总高 = sum 个"宽"单位
  return { id: 'w-auto', name: '条漫自动', cells, ratio: sum, dynamic: true };
}

/* ---------------- 自动匹配 ---------------- */

/**
 * 把分镜序列切成页，并为每页挑选最合适的宫格。
 * 用 DP 在「格数 / 面积分配 / 场景切分」之间取最优。
 */
export function autoLayout(panels, { format = 'page', densityBias = 3 } = {}) {
  if (!panels.length) return [];
  const n = panels.length;
  const w = panels.map(panelWeight);
  const totalW = w.reduce((a, b) => a + b, 0);

  if (format === 'webtoon') {
    const perPage = densityBias >= 6 ? 4 : 4;
    const pages = [];
    for (let i = 0; i < n; i += perPage) {
      const group = panels.slice(i, i + perPage);
      const lay = webtoonLayout(group);
      pages.push({ ...lay, panelIds: group.map(p => p.id) });
    }
    return pages;
  }

  const INF = Infinity;
  const dp = new Array(n + 1).fill(INF);
  const from = new Array(n + 1).fill(-1);
  const pick = new Array(n + 1).fill(null);
  dp[0] = 0;

  for (let i = 1; i <= n; i++) {
    for (let k = 1; k <= 8; k++) {
      const j = i - k;
      if (j < 0) continue;
      if (dp[j] === INF) continue;
      const group = panels.slice(j, i);
      const cands = templatesFor(k, 'page');
      if (!cands.length) continue;
      const gw = w.slice(j, i);
      const sum = gw.reduce((a, b) => a + b, 0);
      const desired = gw.map(x => x / sum).sort((a, b) => b - a);
      const impMax = Math.max(...group.map(g => Number(g.importance) || 3));

      let best = INF, bestT = null;
      for (const t of cands) {
        const rawAreas = t.cells.map(c => c.w * c.h);
        const maxA = Math.max(...rawAreas), minA = Math.min(...rawAreas);
        const areas = rawAreas.slice().sort((a, b) => b - a);
        let fit = 0;
        for (let x = 0; x < k; x++) fit += Math.abs((areas[x] || 0) - (desired[x] || 0));

        // 页面基础开销 + 面积分配误差
        let cost = 10 + fit * 100;
        // 一页 4~6 格是连载漫画的常态：太少像画册，太多挤成邮票
        cost += Math.abs(k - 5) * 3.2;
        if (k >= 7) cost += 22;

        // 层次感：六格一样大就是幻灯片。面积极差太小要罚，主格够大要给奖励
        const sizeSpread = maxA - minA;
        if (k >= 3 && sizeSpread < 0.06) cost += 9;
        if (k >= 4 && sizeSpread > 0.26) cost -= 4.5;
        // 每页至少要有一格是"小格"（≤1/8 页）或细条，用来调节奏
        const hasSliver = t.cells.some(c => (c.w < 0.26 || c.h < 0.16));
        if (k >= 4 && !hasSliver) cost += 3;

        // 大格留给高潮；别把普通推进做成整页
        if (k === 1) {
          if (impMax >= 5) cost -= 24;
          else if (impMax === 4) cost += 8;
          else cost += 28;
        }
        if (k >= 6) cost += 6;

        cost += beatCost(group, t);

        if (cost < best) { best = cost; bestT = t; }
      }
      if (!bestT) continue;

      // 场景切换处切页更自然
      let penalty = 0;
      if (j > 0) {
        const prev = panels[j - 1], cur = panels[j];
        penalty += (prev.scene && cur.scene && prev.scene !== cur.scene) ? -3.5 : 2.5;
      }
      const cost = dp[j] + best + penalty;
      if (cost < dp[i]) { dp[i] = cost; from[i] = j; pick[i] = bestT; }
    }
  }

  const pages = [];
  let cur = n;
  while (cur > 0) {
    const j = from[cur];
    if (j < 0) break;
    const t = pick[cur];
    pages.unshift({
      ...t,
      panelIds: panels.slice(j, cur).map(p => p.id),
    });
    cur = j;
  }
  return varyTemplates(rebalance(pages, panels), panels);
}

/** 相邻两页不许用同一个版式：格数不变的前提下换一个候选，避免整本长得一样 */
function varyTemplates(pages, panels) {
  const map = new Map(panels.map(p => [p.id, p]));
  for (let i = 1; i < pages.length; i++) {
    const prev = pages[i - 1], cur = pages[i];
    if (prev.id !== cur.id) continue;
    const k = cur.panelIds.length;
    const group = cur.panelIds.map(id => map.get(id)).filter(Boolean);
    const want = group.map(p => Number(p.importance) || 3);
    const alt = templatesFor(k, 'page')
      .filter(t => t.id !== prev.id)
      .map(t => {
        const areas = t.cells.map(c => c.w * c.h);
        let fit = 0;
        const impMax = Math.max(...want);
        // 大格给重要的一格
        const bigIdx = areas.indexOf(Math.max(...areas));
        fit += Math.abs((areas[bigIdx] || 0) - 0.55) + (impMax >= 4 ? 0 : 0.4);
        return { t, fit };
      })
      .sort((a, b) => a.fit - b.fit)[0];
    if (alt) pages[i] = { ...alt.t, panelIds: cur.panelIds };
  }
  return pages;
}

/** 连续两页都是整页大格时合并成一页双格，避免整本都是单格页 */
function rebalance(pages, panels) {
  const map = new Map(panels.map(p => [p.id, p]));
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < pages.length - 1; i++) {
      const a = pages[i], b = pages[i + 1];
      if (a.panelIds.length === 1 && b.panelIds.length === 1) {
        const ids = [...a.panelIds, ...b.panelIds];
        const t = TEMPLATES.find(x => x.id === 's2h');
        pages.splice(i, 2, { ...t, panelIds: ids });
        changed = true;
        break;
      }
    }
  }
  return pages;
}

/** 某一页换版式（保持格数不变） */
export function relayoutPage(page, panelsById, templateId) {
  const t = byId(templateId);
  if (!t) return page;
  return { ...page, id: t.id, name: t.name, cells: t.cells, ratio: t.ratio };
}

/** 格子宽高比（用于选图尺寸） */
export function cellAspect(cell, pageRatio = 1.5) {
  const w = cell.w;
  const h = cell.h * pageRatio;
  return w / h;
}

/** 给某格挑一个可用的版式候选列表（同格数） */
export function candidatesFor(n) {
  return TEMPLATES.filter(t => t.cells.length === n);
}
