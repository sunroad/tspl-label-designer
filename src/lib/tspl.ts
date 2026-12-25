import type { LabelElement, LabelSettings, TextElement } from '../types';
import { DOT_FONTS, textWidthDots } from './fonts';
import { mm2d, fmt } from './units';
import { bitmapWidthBytes, normalizeBitmapHex } from './bitmap';
import bwipjs from 'bwip-js/browser';

/** bwip scale=1 时 2 用户单位 = 1 模块；失败时按 Version 1（21）兜底。 */
const qrModuleCache = new Map<string, number>();

export function qrModuleCount(content: string, ecc: string = 'M'): number {
  const key = `${ecc || 'M'}\0${content || '0'}`;
  const hit = qrModuleCache.get(key);
  if (hit) return hit;
  let modules = 21;
  try {
    const svg = bwipjs.toSVG({
      bcid: 'qrcode',
      text: content || '0',
      scale: 1,
      padding: 0,
      paddingwidth: 0,
      paddingheight: 0,
      ...( { eclevel: ecc || 'M' } as object ),
    } as Parameters<typeof bwipjs.toSVG>[0]);
    const units = Number(svg.match(/viewBox="0 0 ([\d.]+)/)?.[1] || 0);
    if (units > 0) modules = Math.max(21, Math.round(units / 2));
  } catch {
    /* 无效内容时用最小版本占位 */
  }
  qrModuleCache.set(key, modules);
  return modules;
}

/** 二维码画布边长（点）= 模块数 × 模块宽度。 */
export function qrDotSize(content: string, cellWidth: number, ecc: string = 'M', minVersion = 1): number {
  const modules = Math.max(qrModuleCount(content, ecc), 21 + (minVersion - 1) * 4);
  return modules * Math.max(1, cellWidth);
}

/**
 * TSPL 的 x-multiplication / y-multiplication 按标签的横向 / 纵向放大。
 * 文本旋转 90°/270° 后，字形宽度方向落到标签纵向、高度方向落到标签横向，
 * 因此字形坐标系内的缩放系数需互换；预览与 ZPL 转换统一以此为基准。
 */
export function textGlyphScale(el: Pick<TextElement, 'rotation' | 'xMult' | 'yMult'>): { sx: number; sy: number } {
  const r = ((el.rotation ?? 0) % 360 + 360) % 360;
  const xMult = el.xMult || 1;
  const yMult = el.yMult || 1;
  return r === 90 || r === 270 ? { sx: yMult, sy: xMult } : { sx: xMult, sy: yMult };
}

/** 估算元素包围盒，单位「点(dot)」，与 TSPL 指令数值 1:1；dpi 仅用于非点阵字体的 mm→点估算 */
export function getBox(el: LabelElement, dpi: number = 203): { w: number; h: number } {
  switch (el.type) {
    case 'text': {
      const f = DOT_FONTS[el.font];
      const { sx, sy } = textGlyphScale(el);
      if (f) {
        return {
          // 内置数字字体与 .BF2 每字符同高，宽度按半角/全角累加
          w: textWidthDots(el.content, el.font) * sx,
          h: f[1] * sy,
        };
      }
      // 非点阵（TrueType/TTF）：3mm 为 1× 基准；xMult/yMult 可含小数以还原 ZPL 绝对点值
      const base = mm2d(3, dpi);
      const h = base * sy;
      const cellW = base * sx;
      return { w: Math.max(4, Array.from(el.content).length * cellW), h };
    }
    case 'barcode': {
      let perChar = el.narrow * 11 * 0.85;
      if (/^EAN|UPCA|UPCE/.test(el.codeType)) perChar = el.narrow * 8.2;
      // 可读文字的基线在条纹下方 2.5 mm；额外留出约 0.5 mm 的字形下降部分。
      return { w: Math.max(10, el.content.length * perChar),
        h: el.height + (el.humanReadable === 1 ? mm2d(3, dpi) : 0) };
    }
    case 'qrcode': {
      const s = qrDotSize(el.content, el.cellWidth, el.ecc, el.minVersion);
      return { w: s, h: s };
    }
    case 'line':
      return { w: el.width, h: el.height };
    case 'image':
      // BITMAP 的宽度以字节为单位（8 点对齐），高度为行数
      if (el.format === 'BITMAP') {
        return { w: bitmapWidthBytes(el.width) * 8, h: Math.max(1, Math.round(el.height)) };
      }
      return { w: el.width, h: el.height };
    case 'box':
    case 'ellipse':
    case 'block':
    case 'reverse':
    case 'diagonal':
    case 'arc':
    case 'barcode2d':
      return { w: el.width, h: el.height };
    case 'circle':
      return { w: el.diameter, h: el.diameter };
    default:
      return { w: 10, h: 10 };
  }
}

// 打印机点参数要求整数；仅在生成指令时取整，画布坐标仍保留编辑精度。
const dot = (value: number): number => Math.round(value);

/** 将画布元素翻译为 TSPL 指令文本；SIZE/GAP 用 mm，点参数在输出时取整 */
export function generateTSPL(label: LabelSettings, elements: LabelElement[]): string {
  const L: string[] = [];
  L.push(`SIZE ${fmt(label.width)} mm,${fmt(label.height)} mm`);
  L.push(`GAP ${fmt(label.gap)} mm,0 mm`);
  L.push(`SPEED ${label.speed}`);
  L.push(`DENSITY ${label.density}`);
  L.push(`DIRECTION ${label.direction}`);
  L.push(`REFERENCE ${dot(label.printOffsetX)},${dot(label.printOffsetY)}`);
  L.push(`CLS`);

  for (const el of elements) {
    switch (el.type) {
      case 'text':
        L.push(
          `TEXT ${dot(el.x)},${dot(el.y)},"${el.font}",${el.rotation ?? 0},${el.xMult},${el.yMult},"${el.content}"`
        );
        break;
      case 'barcode':
        L.push(
          `BARCODE ${dot(el.x)},${dot(el.y)},"${el.codeType}",${dot(el.height)},${el.humanReadable},${el.rotation ?? 0},${dot(el.narrow)},${dot(el.wide)},"${el.content}"`
        );
        break;
      case 'qrcode':
        // TSPL 按行解析指令；换行写成 \[L] / \[R]，避免截断 QRCODE 行
        L.push(
          `QRCODE ${dot(el.x)},${dot(el.y)},${el.ecc},${dot(el.cellWidth)},A,${el.rotation ?? 0},${el.model && el.mask ? `${el.model},${el.mask},` : ''}"${el.content.replace(/\r\n|\r|\n/g, (nl) => (nl === '\r' ? '\\[R]' : '\\[L]'))}"`
        );
        break;
      case 'line':
        L.push(`BAR ${dot(el.x)},${dot(el.y)},${dot(el.width)},${dot(el.height)}`);
        break;
      case 'box':
        L.push(`BOX ${dot(el.x)},${dot(el.y)},${dot(el.x + el.width)},${dot(el.y + el.height)},${dot(el.thickness)}`);
        break;
      case 'ellipse':
        L.push(`ELLIPSE ${dot(el.x)},${dot(el.y)},${dot(el.width)},${dot(el.height)},${dot(el.thickness)}`);
        break;
      case 'circle':
        L.push(`CIRCLE ${dot(el.x)},${dot(el.y)},${dot(el.diameter)},${dot(el.thickness)}`);
        break;
      case 'arc':
        L.push(`ARC ${dot(el.x)},${dot(el.y)},${dot(el.width)},${dot(el.height)},${el.startAngle},${el.sweepAngle},${dot(el.thickness)}`);
        break;
      case 'block':
        L.push(`BLOCK ${dot(el.x)},${dot(el.y)},${dot(el.x + el.width)},${dot(el.y + el.height)}`);
        break;
      case 'reverse':
        L.push(`REVERSE ${dot(el.x)},${dot(el.y)},${dot(el.x + el.width)},${dot(el.y + el.height)}`);
        break;
      case 'diagonal':
        L.push(`DIAGONAL ${dot(el.x)},${dot(el.y)},${dot(el.width)},${dot(el.height)},${dot(el.thickness)}`);
        break;
      case 'image':
        if (el.format === 'BITMAP') {
          // TSPL BITMAP：width 为每行字节数，height 为行数，data 为原始点阵。
          // 文本中以十六进制显示便于编辑/导入，蓝牙打印与下载时转换为原始字节。
          const widthBytes = bitmapWidthBytes(el.width);
          const height = Math.max(1, dot(el.height));
          const mode = el.bitmapMode === 1 || el.bitmapMode === 2 ? el.bitmapMode : 0;
          const data = normalizeBitmapHex(el.bitmapData, widthBytes, height);
          L.push(`BITMAP ${dot(el.x)},${dot(el.y)},${widthBytes},${height},${mode},${data}`);
        } else if (el.format === 'PCX') {
          // PCX 不带宽高；BMP 带宽高（均为点）
          L.push(`PUTPCX ${dot(el.x)},${dot(el.y)},"${el.fileName}"`);
        } else {
          L.push(`PUTBMP ${dot(el.x)},${dot(el.y)},"${el.fileName}",${dot(el.width)},${dot(el.height)}`);
        }
        break;
      case 'barcode2d':
        switch (el.codeType) {
          case 'PDF417':
            L.push(`PDF417 ${dot(el.x)},${dot(el.y)},${dot(el.width)},${dot(el.height)},${el.rotation ?? 0},"${el.content}"`);
            break;
          case 'DMATRIX':
            L.push(`DMATRIX ${dot(el.x)},${dot(el.y)},${dot(el.width)},${dot(el.height)},a1,"${el.content}"`);
            break;
          case 'AZTEC':
            L.push(`AZTEC ${dot(el.x)},${dot(el.y)},${el.rotation ?? 0},0,0,0,0,0,0,"${el.content}"`);
            break;
          case 'MAXICODE':
            L.push(`MAXICODE ${dot(el.x)},${dot(el.y)},4,"${el.content}"`);
            break;
        }
        break;
    }
  }

  L.push(`PRINT ${label.copies},1`);
  return L.join('\n');
}
