/* ============================================================
   config.js —— 常量、风格预设、本地存储
   ============================================================ */

export const STORAGE = {
  cfg: 'bdmx.cfg.v1',
  project: 'bdmx.project.v1',
  seen: 'bdmx.seen',
};

/** 画面风格预设：img 是真实示意图；prefix 拼在每一格提示词最前面 */
export const STYLES = [
  {
    id: 'manga_bw',
    name: '日漫黑白',
    en: 'INK MANGA',
    note: '钢笔线稿 · 网点阴影',
    img: 'assets/style/manga_bw.jpg',
    accent: '#2b2724',
    bw: true,
    prefix: '日式黑白漫画分镜画面，钢笔蘸水笔线稿，粗细变化的墨线，网点点阵阴影，高对比黑白，纸张纹理，电影感构图，无文字',
    negative: '彩色, 文字, 对白气泡, 水印, 签名, 边框, 多格分镜线, 低清晰度, 模糊, 畸形手指, 多余肢体',
  },
  {
    id: 'webtoon',
    name: '韩漫彩漫',
    en: 'WEBTOON',
    note: '赛璐璐上色 · 通透',
    img: 'assets/style/webtoon.jpg',
    accent: '#4a7fb5',
    bw: false,
    prefix: '韩式网络漫画风格，干净利落的线稿，柔和赛璐璐上色，通透的光影，写实比例的人物，浅景深背景，电影级打光，无文字',
    negative: '文字, 对白气泡, 水印, 签名, 分镜线, 脏乱线条, 低清晰度, 畸形手, 多余肢体',
  },
  {
    id: 'guofeng',
    name: '国风水墨',
    en: 'INK WASH',
    note: '宣纸 · 淡彩晕染',
    img: 'assets/style/guofeng.jpg',
    accent: '#8d9aa0',
    bw: false,
    prefix: '国风水墨漫画，宣纸质感，淡彩晕染，枯笔飞白，写意人物线条，留白构图，古典氛围，画面有呼吸感，无文字',
    negative: '文字, 对白气泡, 水印, 现代建筑, 低清晰度, 畸形手',
  },
  {
    id: 'sketch',
    name: '手绘速写',
    en: 'SKETCH',
    note: '铅笔 · 水彩颗粒',
    img: 'assets/style/sketch.jpg',
    accent: '#b9a88a',
    bw: false,
    prefix: '手绘水彩速写风格，铅笔起稿线，水彩晕染，纸张颗粒纹理，随性笔触，暖灰调，艺术家手稿感，无文字',
    negative: '文字, 对白气泡, 水印, 3D渲染, 塑料感, 低清晰度, 照片',
  },
  {
    id: 'comic_us',
    name: '欧美美漫',
    en: 'AMERICAN',
    note: '粗描边 · 高饱和',
    img: 'assets/style/comic_us.jpg',
    accent: '#d94b3c',
    bw: false,
    prefix: '美式漫画风格，粗重黑色描边，高饱和平涂色块，戏剧性顶光，强透视，粗颗粒网点，英雄分镜质感，无文字',
    negative: '文字, 对白气泡, 水印, 日系萌系, 低清晰度, 畸形手',
  },
  {
    id: 'picturebook',
    name: '治愈绘本',
    en: 'PICTURE BOOK',
    note: '蜡笔 · 暖色',
    img: 'assets/style/picturebook.jpg',
    accent: '#e0a15c',
    bw: false,
    prefix: '治愈系绘本着色，蜡笔与色铅笔质感，柔和暖色，圆润造型，温柔光线，纸张纹理，童书插画感，无文字',
    negative: '文字, 对白气泡, 水印, 写实照片, 血腥, 低清晰度',
  },
];

/** 剧情分型：拆镜时给每格打标签，宫格匹配据此选版式 */
export const BEATS = [
  { id: 'dialogue', name: '对话', hint: '两人对谈，脸部表演为主' },
  { id: 'action', name: '动作', hint: '打斗、奔跑、爆发' },
  { id: 'scene', name: '环境', hint: '空镜、场景交代、氛围' },
  { id: 'emotion', name: '情绪', hint: '特写、内心、静止' },
  { id: 'turn', name: '转折', hint: '剧情反转，需要大格' },
];

export const SHOTS = ['大远景', '远景', '全景', '中景', '中近景', '近景', '特写', '大特写'];
export const CAMERAS = ['平视', '俯拍', '仰拍', '过肩', '侧面', '背面', '倾斜构图'];

export const DEFAULT_CFG = {
  base: 'https://mx.fakashop.ccwu.cc/v1',
  key: '',
  // 中转站默认模型（可在设置里点「拉取模型列表」换成你账号可用的）
  textModel: 'deepseek/deepseek-v4-flash',
  imageModel: 'dola-seedream-5.0-flash-t2i',
  sizeMode: 'auto',
  concurrency: 2,
  demo: false,
  proxy: false,
  preset: 'bairimeng',
  refMode: 'off',   // off | prev | url
  refUrl: '',
  motion: true,
};

export const PRESETS = {
  bairimeng: { base: 'https://mx.fakashop.ccwu.cc/v1', text: 'deepseek/deepseek-v4-flash', image: 'dola-seedream-5.0-flash-t2i' },
  openai: { base: 'https://api.openai.com/v1', text: 'gpt-4o-mini', image: 'gpt-image-1' },
  custom: { base: '', text: '', image: '' },
};

/** 文本模型关键字（用于从模型列表里分类） */
export const TEXT_MODEL_HINTS = /(gpt|claude|gemini|glm|qwen|deepseek|doubao|seed|moonshot|kimi|llama|mistral|grok|o1|o3|o4|ernie|hunyuan|spark|step|yi-|abab|internlm|baichuan)/i;
export const IMAGE_MODEL_HINTS = /(image|img|dall|flux|mj|midjourney|banana|sd|stable|diffusion|kling|seedream|jimeng|wanx|hunyuan-image|kolors|gpt-image|imagen|recraft|ideogram)/i;

export const LS = {
  get(k, fallback) {
    try {
      const v = localStorage.getItem(k);
      return v ? JSON.parse(v) : fallback;
    } catch { return fallback; }
  },
  set(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn('存储失败', e); }
  },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};

export const uid = (p = 'p') => p + Math.random().toString(36).slice(2, 9);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const sleep = (ms) => new Promise(r => setTimeout(r, ms));
