/**
 * TSPL BITMAP 1 位点阵工具（纯函数，不依赖 DOM，便于测试）。
 *
 * TSPL BITMAP x,y,width,height,mode,data：
 * - width 为每行字节数（1 字节 = 8 点），height 为行数（点）；
 * - data 为 width × height 字节的原始点阵，逐行排列；
 * - 每字节 MSB 对应最左点，0 = 黑点（打印）、1 = 白点（TSPL BITMAP 约定）；
 * - mode：0 覆盖 / 1 OR / 2 XOR。
 */

/** 点阵宽度（点）→ 每行字节数（至少 1 字节，向上取整） */
export function bitmapWidthBytes(widthDots: number): number {
  return Math.max(1, Math.ceil(Math.max(0, widthDots) / 8));
}

/** 清理十六进制输入：去掉空白与非法字符并转大写 */
export function sanitizeBitmapHex(input: string | undefined): string {
  return (input ?? '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
}

/** 字节数组 → 大写十六进制字符串 */
export function bytesToBitmapHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0').toUpperCase();
  return out;
}

/** 宽松解析十六进制（忽略非法字符，奇数位丢弃末尾半字节）；用于预览与面板统计 */
export function hexToBitmapBytes(input: string | undefined): Uint8Array<ArrayBuffer> {
  const clean = sanitizeBitmapHex(input);
  const even = clean.length % 2 ? clean.slice(0, -1) : clean;
  const out = new Uint8Array(even.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(even.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** 严格解析十六进制（允许空白）；为空、奇数位或含非法字符时返回 null */
export function parseBitmapHexStrict(input: string): Uint8Array<ArrayBuffer> | null {
  const clean = input.replace(/\s+/g, '');
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/**
 * 将点阵数据规范化为 widthBytes × height 字节：不足补 0xFF（白点），超出截断。
 * 返回大写十六进制字符串，长度恒为 widthBytes × height × 2。
 */
export function normalizeBitmapHex(input: string | undefined, widthBytes: number, height: number): string {
  const total = Math.max(0, widthBytes) * Math.max(0, height);
  const src = hexToBitmapBytes(input);
  const out = new Uint8Array(total).fill(0xff);
  out.set(src.subarray(0, total));
  return bytesToBitmapHex(out);
}

/** 点阵字节按位取反（0↔1 极性互换），用于旧缓存数据迁移 */
export function invertBitmapHex(input: string | undefined): string {
  const bytes = hexToBitmapBytes(input);
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= 0xff;
  return bytesToBitmapHex(bytes);
}

/**
 * 把 RGBA 像素（ImageData.data，宽 = widthBytes × 8，高 = height）转为点阵十六进制。
 * 亮度低于阈值（默认 128）且不透明的像素记为黑点（位 = 0），其余为白点（位 = 1）。
 */
export function rgbaToBitmapHex(
  rgba: ArrayLike<number>,
  widthBytes: number,
  height: number,
  threshold: number = 128,
): string {
  const width = widthBytes * 8;
  const bytes = new Uint8Array(widthBytes * height).fill(0xff);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (i + 3 >= rgba.length) break;
      if (rgba[i + 3] < 128) continue;
      const luma = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      if (luma < threshold) bytes[y * widthBytes + (x >> 3)] &= ~(0x80 >> (x & 7));
    }
  }
  return bytesToBitmapHex(bytes);
}

/**
 * 生成点阵的 SVG path（坐标单位：点），按行合并连续黑点为矩形路径。
 * 供画布预览按元素缩放/旋转绘制，避免为每个黑点创建 DOM 节点。
 */
export function bitmapSvgPath(input: string | undefined, widthBytes: number, height: number): string {
  const bytes = hexToBitmapBytes(normalizeBitmapHex(input, widthBytes, height));
  const width = widthBytes * 8;
  const isBlack = (x: number, y: number): boolean =>
    ((bytes[y * widthBytes + (x >> 3)] >> (7 - (x & 7))) & 1) === 0;
  let d = '';
  for (let y = 0; y < height; y++) {
    let x = 0;
    while (x < width) {
      if (!isBlack(x, y)) { x++; continue; }
      const start = x;
      while (x < width && isBlack(x, y)) x++;
      d += `M${start} ${y}h${x - start}v1h${start - x}z`;
    }
  }
  return d;
}

/**
 * 在给定宽高（点）内等比适配图片，宽度按 8 点对齐（BITMAP 以字节为单位）。
 * 返回实际绘制的宽高（点）与每行字节数。
 */
export function fitBitmapSize(
  imageWidth: number,
  imageHeight: number,
  boxWidth: number,
  boxHeight: number,
): { widthBytes: number; width: number; height: number } {
  const maxBytes = Math.max(1, Math.floor(boxWidth / 8));
  const maxWidth = maxBytes * 8;
  const maxHeight = Math.max(1, Math.round(boxHeight));
  const safeW = Math.max(1, imageWidth);
  const safeH = Math.max(1, imageHeight);
  const scale = Math.min(maxWidth / safeW, maxHeight / safeH);
  const widthBytes = Math.min(maxBytes, Math.max(1, Math.round((safeW * scale) / 8)));
  const width = widthBytes * 8;
  const height = Math.max(1, Math.min(maxHeight, Math.round(safeH * (width / safeW))));
  return { widthBytes, width, height };
}

/** 按当前点阵宽高比例，由新的宽度（字节）计算等比宽高（点） */
export function resizeBitmapWidth(
  widthBytes: number,
  currentWidthDots: number,
  currentHeightDots: number,
): { width: number; height: number } {
  const width = Math.max(1, Math.round(widthBytes)) * 8;
  const ratio = currentWidthDots > 0 ? currentHeightDots / currentWidthDots : 1;
  return { width, height: Math.max(1, Math.round(width * ratio)) };
}

/** 按当前点阵宽高比例，由新的高度（点）计算等比宽高（点）；宽度按 8 点对齐 */
export function resizeBitmapHeight(
  heightDots: number,
  currentWidthDots: number,
  currentHeightDots: number,
): { width: number; height: number } {
  const height = Math.max(1, Math.round(heightDots));
  const ratio = currentHeightDots > 0 ? currentWidthDots / currentHeightDots : 1;
  const width = Math.max(8, Math.round((height * ratio) / 8) * 8);
  return { width, height };
}

/** 上传原图副本的最长边与 data URL 长度上限（控制 localStorage 占用） */
const MAX_SOURCE_SIDE = 1024;
const MAX_SOURCE_CHARS = 400_000;
/** 持久化的 bitmapSource 最大长度（documentStorage 校验用） */
export const MAX_BITMAP_SOURCE_CHARS = 3_000_000;

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片解码失败，请换用 PNG / JPG / BMP 图片'));
    image.src = src;
  });
}

function drawBitmapHex(img: HTMLImageElement, widthDots: number, heightDots: number): string {
  const widthBytes = bitmapWidthBytes(widthDots);
  const width = widthBytes * 8;
  const height = Math.max(1, Math.round(heightDots));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('当前浏览器无法创建画布');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const { data } = ctx.getImageData(0, 0, width, height);
  return rgbaToBitmapHex(data, widthBytes, height);
}

/** 把原图缩到最长边 ≤ 1024px 后保存为 data URL（白底；PNG 过大时改用 JPEG） */
function encodeBitmapSource(img: HTMLImageElement): string {
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const scale = Math.min(1, MAX_SOURCE_SIDE / Math.max(1, w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法创建画布');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const png = canvas.toDataURL('image/png');
  return png.length > MAX_SOURCE_CHARS ? canvas.toDataURL('image/jpeg', 0.9) : png;
}

/**
 * 浏览器端：导入本地图片（PNG/JPG/BMP 等），按给定框等比缩放生成 1 位点阵，
 * 同时保留缩放后的原图副本，供后续修改宽高时重新生成。
 * 白底黑点阈值 128；透明像素按白点处理。
 */
export async function importBitmapImage(
  file: Blob,
  boxWidth: number,
  boxHeight: number,
): Promise<{ width: number; height: number; bitmapData: string; source: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(url);
    const source = encodeBitmapSource(img);
    const fit = fitBitmapSize(img.naturalWidth || img.width, img.naturalHeight || img.height, boxWidth, boxHeight);
    return { width: fit.width, height: fit.height, bitmapData: drawBitmapHex(img, fit.width, fit.height), source };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 按保存的原图副本重新生成指定宽高（点）的 1 位点阵 */
export async function rasterizeBitmapSource(
  source: string,
  widthDots: number,
  heightDots: number,
): Promise<string> {
  const img = await loadImageElement(source);
  return drawBitmapHex(img, widthDots, heightDots);
}
