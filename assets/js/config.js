/* ============================================================
   config.js —— 常量、风格预设、本地存储
   ============================================================ */

export const STORAGE = {
  cfg: 'mforge.cfg.v1',
  project: 'mforge.project.v1',
};

/** 画面风格预设：prefix 会拼在每一格图像提示词最前面 */
export const STYLES = [
  {
    id: 'manga_bw',
    name: '日漫黑白',
    note: '钢笔线稿 · 网点阴影',
    swatch: 'repeating-linear-gradient(45deg,#2b2724 0 2px,#f4f0e6 2px 6px)',
    bw: true,
    prefix: '日式黑白漫画分镜画面，钢笔线稿，粗细变化的墨线，网点点阵阴影，高对比黑白，纸张纹理，构图干净，无文字',
    negative: '彩色, 文字, 对白气泡, 水印, 签名, 边框, 多格分镜线, 低清晰度, 模糊, 畸形手指, 多余肢体',
  },
  {
    id: 'webtoon',
    name: '韩漫彩漫',
    note: '赛璐璐上色 · 通透',
    swatch: 'linear-gradient(135deg,#a8c8e8,#f2d5c4 55%,#8fa9c9)',
    bw: false,
    prefix: '韩式网络漫画风格，干净利落的线稿，柔和赛璐璐上色，通透的光影，写实比例的人物，浅景深背景，无文字',
    negative: '文字, 对白气泡, 水印, 签名, 分镜线, 脏乱线条, 低清晰度, 畸形手, 多余肢体',
  },
  {
    id: 'guofeng',
    name: '国风水墨',
    note: '宣纸 · 淡彩晕染',
    swatch: 'linear-gradient(135deg,#e9e2cf,#b9c7bd 50%,#8d9aa0)',
    bw: false,
    prefix: '国风水墨漫画，宣纸质感，淡彩晕染，枯笔飞白，写意人物线条，留白构图，古典氛围，无文字',
    negative: '文字, 对白气泡, 水印, 现代建筑, 低清晰度, 畸形手',
  },
  {
    id: 'sketch',
    name: '手绘速写',
    note: '铅笔 · 水彩颗粒',
    swatch: 'linear-gradient(135deg,#f3e9d2,#dcd0b4 60%,#b9a88a)',
    bw: false,
    prefix: '手绘水彩速写风格，铅笔起稿线，水彩晕染，纸张颗粒纹理，随性笔触，暖灰调，无文字',
    negative: '文字, 对白气泡, 水印, 3D渲染, 塑料感, 低清晰度',
  },
  {
    id: 'comic_us',
    name: '欧美美漫',
    note: '粗描边 · 高饱和',
    swatch: 'linear-gradient(135deg,#e05a3c,#2b3d78 60%,#f0c04a)',
    bw: false,
    prefix: '美式漫画风格，粗重黑色描边，高饱和平涂色块，戏剧性顶光，强透视，粗颗粒网点，无文字',
    negative: '文字, 对白气泡, 水印, 日系萌系, 低清晰度, 畸形手',
  },
  {
    id: 'picturebook',
    name: '治愈绘本',
    note: '蜡笔 · 暖色',
    swatch: 'linear-gradient(135deg,#f7dfb8,#e7b9a4 55%,#a9c8b0)',
    bw: false,
    prefix: '治愈系绘本着色，蜡笔与色铅笔质感，柔和暖色，圆润造型，温柔光线，纸张纹理，无文字',
    negative: '文字, 对白气泡, 水印, 写实照片, 血腥, 低清晰度',
  },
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
};

export const PRESETS = {
  bairimeng: 'https://mx.fakashop.ccwu.cc/v1',
  openai: 'https://api.openai.com/v1',
  custom: '',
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
