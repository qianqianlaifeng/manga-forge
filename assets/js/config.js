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
    note: '蘸水笔线稿 · 网点阴影',
    group: '日系',
    img: 'assets/style/manga_bw.jpg',
    bw: true,
    prefix: '日式黑白漫画分镜画面，钢笔蘸水笔线稿，粗细变化的墨线，网点点阵阴影，高对比黑白，纸张纹理，电影感构图，无文字',
    negative: '彩色, 文字, 对白气泡, 水印, 签名, 边框, 多格分镜线, 低清晰度, 模糊, 畸形手指, 多余肢体',
  },
  {
    id: 'shoujo',
    name: '少女漫',
    en: 'SHOJO',
    note: '纤细线稿 · 柔光花瓣',
    group: '日系',
    img: 'assets/style/shoujo.jpg',
    bw: false,
    prefix: '日式少女漫画风格，纤细柔美的线稿，大眼睛与高光，网点与飘散花瓣，柔光泛白，粉彩点缀，无文字',
    negative: '文字, 对白气泡, 水印, 粗重黑边, 写实照片, 低清晰度, 畸形手',
  },
  {
    id: 'webtoon',
    name: '韩漫彩漫',
    en: 'WEBTOON',
    note: '赛璐璐上色 · 通透',
    group: '日系',
    img: 'assets/style/webtoon.jpg',
    bw: false,
    prefix: '韩式网络漫画风格，干净利落的线稿，柔和赛璐璐上色，通透的光影，写实比例的人物，浅景深背景，电影级打光，无文字',
    negative: '文字, 对白气泡, 水印, 签名, 分镜线, 脏乱线条, 低清晰度, 畸形手, 多余肢体',
  },
  {
    id: 'chibi',
    name: 'Q版萌系',
    en: 'CHIBI',
    note: '二头身 · 圆脸大眼',
    group: '日系',
    img: 'assets/style/chibi.jpg',
    bw: false,
    prefix: 'Q版萌系漫画风格，二头身，圆脸大眼睛，粗软描边，明快平涂，可爱表情，无文字',
    negative: '文字, 对白气泡, 水印, 写实比例, 恐怖, 低清晰度, 多余肢体',
  },
  {
    id: 'guofeng',
    name: '国风水墨',
    en: 'INK WASH',
    note: '宣纸 · 淡彩晕染',
    group: '国风',
    img: 'assets/style/guofeng.jpg',
    bw: false,
    prefix: '国风水墨漫画，宣纸质感，淡彩晕染，枯笔飞白，写意人物线条，背景完整铺满画面，古典氛围，画面有呼吸感，无文字',
    negative: '文字, 对白气泡, 水印, 现代建筑, 低清晰度, 畸形手, 大面积空白, 未完成的画面, 纯白背景',
  },
  {
    id: 'hongkong',
    name: '港漫武侠',
    en: 'KUNG FU',
    note: '重墨硬线 · 劲风',
    group: '国风',
    img: 'assets/style/hongkong.jpg',
    bw: false,
    prefix: '香港武侠漫画风格，重墨硬朗线条，浓黑大面积阴影，强对比，衣摆与发丝带劲风，粗粝印刷质感，无文字',
    negative: '文字, 对白气泡, 水印, 日系萌系, 低清晰度, 畸形手',
  },
  {
    id: 'comic_us',
    name: '美漫英雄',
    en: 'AMERICAN',
    note: '粗描边 · 高饱和',
    group: '欧美',
    img: 'assets/style/comic_us.jpg',
    bw: false,
    prefix: '美式漫画风格，粗重黑色描边，高饱和平涂色块，戏剧性顶光，强透视，粗颗粒网点，英雄分镜质感，无文字',
    negative: '文字, 对白气泡, 水印, 日系萌系, 低清晰度, 畸形手',
  },
  {
    id: 'indie',
    name: '欧美独立',
    en: 'INDIE',
    note: '扁平线描 · 少色',
    group: '欧美',
    img: 'assets/style/indie.jpg',
    bw: false,
    prefix: '欧美独立漫画风格，扁平简洁的线描，有限的三四色平涂，大量留白，版画质感，无文字',
    negative: '文字, 对白气泡, 水印, 写实照片, 厚涂, 低清晰度',
  },
  {
    id: 'noir',
    name: '黑色电影',
    en: 'NOIR',
    note: '硬光高反差 · 剪影',
    group: '欧美',
    img: 'assets/style/noir.jpg',
    bw: true,
    prefix: '黑白黑色电影漫画风格，硬光高反差，大面积纯黑阴影，雪粒噪点，人物近乎剪影，硬派悬疑气质，无文字',
    negative: '彩色, 文字, 对白气泡, 水印, 柔光, 低清晰度, 畸形手',
  },
  {
    id: 'painterly',
    name: '厚涂电影',
    en: 'PAINTERLY',
    note: '笔触堆叠 · 体积光',
    group: '风格化',
    img: 'assets/style/painterly.jpg',
    bw: false,
    prefix: '厚涂数字绘画风格，明显的笔触与颜料堆叠，体积光穿过雪雾，冷暖对比，电影概念设定稿，写实比例，无文字',
    negative: '文字, 对白气泡, 水印, 卡通大眼, 平涂, 低清晰度',
  },
  {
    id: 'cyber',
    name: '赛博霓虹',
    en: 'CYBERPUNK',
    note: '紫青辉光 · 湿地面',
    group: '风格化',
    img: 'assets/style/cyber.jpg',
    bw: false,
    prefix: '赛博朋克漫画风格，霓虹紫青强光，湿冷反光地面，管线与全息招牌，颗粒辉光，电影氛围，无文字',
    negative: '文字, 对白气泡, 水印, 日间强光, 田园, 低清晰度',
  },
  {
    id: 'pixel',
    name: '像素风',
    en: 'PIXEL',
    note: '方块像素 · 复古游戏',
    group: '风格化',
    img: 'assets/style/pixel.jpg',
    bw: false,
    prefix: '像素画风格，明显的正方形像素块，低分辨率锯齿边缘，有限的16色调色板，复古游戏画面质感，无文字',
    negative: '抗锯齿, 写实, 涂抹, 文字, 对白气泡, 水印, 低清晰度',
  },
  {
    id: 'sketch',
    name: '手绘速写',
    en: 'SKETCH',
    note: '铅笔 · 水彩颗粒',
    group: '手绘',
    img: 'assets/style/sketch.jpg',
    bw: false,
    prefix: '手绘水彩速写风格，铅笔起稿线，水彩晕染，纸张颗粒纹理，随性笔触，暖灰调，艺术家手稿感，无文字',
    negative: '文字, 对白气泡, 水印, 3D渲染, 塑料感, 低清晰度, 照片',
  },
  {
    id: 'picturebook',
    name: '治愈绘本',
    en: 'PICTURE BOOK',
    note: '蜡笔 · 暖色',
    group: '手绘',
    img: 'assets/style/picturebook.jpg',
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
  textModel: 'deepseek/deepseek-v4-flash',
  imageModel: 'dola-seedream-5.0-flash-t2i',
  sizeMode: 'auto',
  concurrency: 2,
  demo: false,
  proxy: false,
  preset: 'bairimeng',
  refMode: 'off',
  refUrl: '',
  motion: true,
  lockChars: true,
  craft: true,
};

export const PRESETS = {
  bairimeng: { base: 'https://mx.fakashop.ccwu.cc/v1', text: 'deepseek/deepseek-v4-flash', image: 'dola-seedream-5.0-flash-t2i' },
  openai: { base: 'https://api.openai.com/v1', text: 'gpt-4o-mini', image: 'gpt-image-1' },
  custom: { base: '', text: '', image: '' },
};

export const TEXT_MODEL_HINTS = /(gpt|claude|gemini|glm|qwen|deepseek|doubao|seed|moonshot|kimi|llama|mistral|grok|o1|o3|o4|ernie|hunyuan|spark|step|yi-|abab|internlm|baichuan|agnes|chat|instruct|turbo|text)/i;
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
