// TSPL 内置点阵字体规格：[半角单元宽, 高]（单位：点），与 TSC TSPL/TSPL2 手册一致
// 内置数字字体（等宽，仅英数）：1=8×12, 2=12×20, 3=16×24, 4=24×32, 5=32×48
// 中文点阵字体：全角中文占 2 个半角单元
//   TSS/TST 24.BF2：中文 24×24，英数 12×24
//   TSS/TST 16.BF2：中文 16×16，英数 8×16
// TSS=简体(GB 码)、TST=繁体(Big5 码)：点阵字体按码表寻址，发送端须用对应编码，UTF-8 会乱码
export const DOT_FONTS: Record<string, [number, number]> = {
  '1': [8, 12],
  '2': [12, 20],
  '3': [16, 24],
  '4': [24, 32],
  '5': [32, 48],
  'TSS16.BF2': [8, 16],
  'TST16.BF2': [8, 16],
  'TSS24.BF2': [12, 24],
  'TST24.BF2': [12, 24],
};

export interface FontOption {
  value: string;
  label: string;
}

export const FONTS: FontOption[] = [
  { value: '0', label: '内置 0 · TrueType 可缩放 (TSPL2)' },
  { value: '1', label: '内置 1 · 8×12' },
  { value: '2', label: '内置 2 · 12×20' },
  { value: '3', label: '内置 3 · 16×24' },
  { value: '4', label: '内置 4 · 24×32' },
  { value: '5', label: '内置 5 · 32×48' },
  { value: 'TSS16.BF2', label: 'TSS16.BF2 简体中文 16×16 (GB)' },
  { value: 'TST16.BF2', label: 'TST16.BF2 繁体中文 16×16 (Big5)' },
  { value: 'TSS24.BF2', label: 'TSS24.BF2 简体中文 24×24 (GB)' },
  { value: 'TST24.BF2', label: 'TST24.BF2 繁体中文 24×24 (Big5)' },
  { value: 'Arial', label: 'Arial (TTF)' },
];

// 自定义字体持久化 key；仅保存名字，点阵未知时按 TTF 等比估算
const CUSTOM_FONTS_KEY = 'tspl:customFonts';

/** 读取用户自定义字体名列表（本地持久化） */
export function loadCustomFonts(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_FONTS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
  } catch {
    return [];
  }
}

/** 新增自定义字体名（去重，返回更新后的列表） */
export function addCustomFont(name: string): string[] {
  const trimmed = name.trim();
  if (!trimmed) return loadCustomFonts();
  const list = loadCustomFonts();
  if (list.includes(trimmed)) return list;
  const next = [...list, trimmed];
  try { localStorage.setItem(CUSTOM_FONTS_KEY, JSON.stringify(next)); } catch { /* 隐私模式写入失败忽略 */ }
  return next;
}

export const BARCODE_TYPES = [
  '128', 'EAN128', '39', '93', 'EAN13', 'EAN8', 'UPCA', 'UPCE',
  'CODABAR', 'ITF14', 'EAN14', '25', 'MSI', 'PLESSEY',
];

/** 二维条码码制（合并为 barcode2d 元素类型） */
export const BARCODE2D_TYPES = ['PDF417', 'DMATRIX', 'AZTEC', 'MAXICODE'];

/** 位图图像格式（image 元素） */
export const IMAGE_FORMATS = ['BMP', 'PCX'];

export const ROTATIONS = [0, 90, 180, 270];

export const ECCS = ['L', 'M', 'Q', 'H'];

/** 判断字符是否为全角（中文等），用于按点阵单元宽度排布 */
export const isCJK = (ch: string): boolean => /[　-〿一-鿿＀-￯]/.test(ch);

/** 是否为中文半角/全角点阵字体（全角占 2 单元、半角占 1 单元）：仅 .BF2 */
export const isCJKDotFont = (font: string): boolean => font.toUpperCase().endsWith('.BF2');

/** 单字符在该点阵字体下的 [宽, 高]（点） */
export const charDotSize = (font: string, ch: string): [number, number] | null => {
  const f = DOT_FONTS[font];
  if (!f) return null;
  if (isCJKDotFont(font)) {
    return [f[0] * (isCJK(ch) ? 2 : 1), f[1]];
  }
  // 内置 1–5 为固定字宽数字字体，每字符占 [宽, 高]
  return f;
};

/** 字符串在该点阵字体下的总宽度（点，未乘 xMult） */
export const textWidthDots = (s: string, font: string): number => {
  const f = DOT_FONTS[font];
  if (!f) return displayWidth(s);
  let w = 0;
  for (const ch of s) {
    const size = charDotSize(font, ch);
    w += size ? size[0] : f[0];
  }
  return w;
};

/** 计算字符串显示宽度，中文等全角字符按 2 个字符宽计（用于 TrueType 等比字体） */
export const displayWidth = (s: string): number => {
  let w = 0;
  for (const ch of s) w += isCJK(ch) ? 2 : 1;
  return w;
};

/** 计算字符串在该点阵字体下占用的「单元」数：
 *  .BF2 全角=2、半角=1；内置数字字体一律 1 单元/字符。 */
export const cellCount = (s: string, font: string): number => {
  if (isCJKDotFont(font)) return displayWidth(s);
  return Array.from(s).length;
};
