import type { LabelElement, LabelSettings } from '../types';
import { DOT_FONTS } from './fonts';
import { mm2d } from './units';

export interface ZplResult { code: string; warnings: string[] }

const dot = (value: number) => Math.round(value);
const orientation = (rotation = 0) => ({ 0: 'N', 90: 'R', 180: 'I', 270: 'B' })[rotation] ?? 'N';

// ^FH decodes hexadecimal UTF-8 bytes. Escape every byte so data cannot inject ZPL
// commands, and underscores cannot accidentally become hexadecimal escape prefixes.
function field(value: string): string {
  return `^FH^FD${Array.from(new TextEncoder().encode(value), (byte) => `_${byte.toString(16).padStart(2, '0').toUpperCase()}`).join('')}^FS`;
}
const barcodeCommands: Record<string, string> = { '128': 'BC', '39': 'B3' };

/** Convert the editable label to ZPL II. Warnings identify fields without a faithful mapping. */
export function generateZPL(label: LabelSettings, elements: LabelElement[]): ZplResult {
  const warnings: string[] = [];
  const lines = [
    '^XA', '^CI28',
    `^PW${mm2d(label.width, label.dpi)}`,
    `^LL${mm2d(label.height, label.dpi)}`,
    `^LS${dot(label.printOffsetX)}`,
    `^LT${dot(label.printOffsetY)}`,
    `^PR${label.speed}`,
    `^MD${label.density - 10}`,
  ];
  if (label.gap > 0) warnings.push('标签间隙需在 ZPL 打印机的介质校准中设置。');
  if (label.direction !== 0) warnings.push('打印方向需要在 ZPL 打印机中核对。');

  for (const [index, el] of elements.entries()) {
    const at = `第 ${index + 1} 个元素（${el.type}）`;
    const origin = `^FO${dot(el.x)},${dot(el.y)}`;
    switch (el.type) {
      case 'text': {
        const font = DOT_FONTS[el.font];
        const height = dot((font?.[1] ?? label.dpi * 3 / 25.4) * el.yMult);
        const width = dot((font?.[0] ?? label.dpi * 3 / 25.4) * el.xMult);
        if (!font) warnings.push(`${at}：字体 ${el.font} 在 ZPL 中需安装对应字体；当前使用内置字体 0。`);
        if (/[^\x00-\x7f]/.test(el.content)) warnings.push(`${at}：非 ASCII 字符需打印机安装支持该字符的字体；内置字体 0 可能无法显示。`);
        lines.push(`${origin}^A0${orientation(el.rotation)},${height},${width}${field(el.content)}`);
        break;
      }
      case 'barcode': {
        const command = barcodeCommands[el.codeType];
        if (!command) {
          warnings.push(`${at}：${el.codeType} 没有可靠的 ZPL 映射，已跳过。`);
          break;
        }
        lines.push(`^BY${dot(el.narrow)},${Math.max(2, Math.min(3, el.wide / el.narrow))},${dot(el.height)}`);
        lines.push(command === 'BC'
          ? `${origin}^BC${orientation(el.rotation)},${dot(el.height)},${el.humanReadable ? 'Y' : 'N'},N${field(el.content)}`
          : `${origin}^B3${orientation(el.rotation)},N,${dot(el.height)},${el.humanReadable ? 'Y' : 'N'},N${field(el.content)}`);
        break;
      }
      case 'qrcode':
        lines.push(`${origin}^BQN,2,${dot(el.cellWidth)}${field(`LA,${el.content}`)}`);
        if (el.rotation) warnings.push(`${at}：ZPL 二维码不支持此旋转角度。`);
        if (el.ecc !== 'M') warnings.push(`${at}：ZPL 自动二维码纠错级别由打印机决定，无法固定为 ${el.ecc}。`);
        break;
      case 'line':
      case 'block':
        lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.height)}^FS`);
        break;
      case 'box':
        lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.thickness)}^FS`);
        break;
      case 'ellipse':
        lines.push(`${origin}^GE${dot(el.width)},${dot(el.height)},${dot(el.thickness)}^FS`);
        break;
      case 'circle':
        lines.push(`${origin}^GC${dot(el.diameter)},${dot(el.thickness)}^FS`);
        break;
      case 'reverse':
        lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.height)}^FR^FS`);
        break;
      case 'diagonal':
        lines.push(`${origin}^GD${dot(el.width)},${dot(el.height)},${dot(el.thickness)},B,L^FS`);
        break;
      case 'arc':
      case 'image':
      case 'barcode2d':
        warnings.push(`${at}：${el.type === 'image' ? '图片只保存了打印机中的文件名，没有可转换的图像数据' : '没有可靠的 ZPL 映射'}，已跳过。`);
        break;
    }
  }
  lines.push(`^PQ${label.copies}`, '^XZ');
  return { code: lines.join('\n'), warnings };
}
