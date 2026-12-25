import type { LabelElement, LabelSettings } from '../types';
import { DOT_FONTS } from './fonts';
import { d2mm, fmt, mm2d } from './units';
import { qrDotSize, textGlyphScale } from './tspl';

export interface ZplResult { code: string; warnings: string[] }
export interface ZplImportResult { text: string; warnings: string[] }

interface ZplCommand {
  code: string;
  rawParams: string;
  params: string[];
}

const dot = (value: number) => Math.round(value);
const orientation = (rotation = 0) => ({ 0: 'N', 90: 'R', 180: 'I', 270: 'B' } as const)[rotation as 0 | 90 | 180 | 270] ?? 'N';
const rotationOf = (value?: string) => ({ N: 0, R: 90, I: 180, B: 270 } as const)[(value ?? 'N').toUpperCase() as 'N' | 'R' | 'I' | 'B'] ?? 0;
const isOrient = (value?: string) => !!value && /^[NRIB]$/i.test(value);

/** ^A/^BQ 等：首参可能是方向字母，也可能缺省而沿用 ^FW。 */
function parseOrientSize(params: string[], fallback: number): { rotation: number; height: number; width: number; rest: string[] } {
  if (isOrient(params[0])) {
    return {
      rotation: rotationOf(params[0]),
      height: Number(params[1]) || 0,
      width: Number(params[2]) || 0,
      rest: params.slice(3),
    };
  }
  const nums = params[0] === '' ? params.slice(1) : params;
  return {
    rotation: fallback,
    height: Number(nums[0]) || 0,
    width: Number(nums[1]) || 0,
    rest: nums.slice(2),
  };
}

function cleanFontName(value: string): string {
  const trimmed = value.trim();
  const noDrive = trimmed.replace(/^[A-Z]:/i, '');
  return noDrive.replace(/\\/g, '/').split('/').pop() || trimmed;
}

function cleanQrPayload(content: string): string {
  return content.match(/^LA,([\s\S]+)$/i)?.[1]
    ?? content.match(/^.{1,3},A,?([\s\S]+)$/i)?.[1]
    ?? content.match(/^[^,]+,([\s\S]+)$/)?.[1]
    ?? content;
}

/** ^CI28 下明文 UTF-8；^ ~ _ 及换行经 ^FH_ 转义，避免注入指令或截断字段。 */
function field(value: string): string {
  if (!/[\^~_\r\n]/.test(value)) return `^FD${value}^FS`;
  let escaped = '';
  for (const ch of value) {
    if (ch === '^' || ch === '~' || ch === '_' || ch === '\r' || ch === '\n') {
      for (const byte of new TextEncoder().encode(ch)) {
        escaped += `_${byte.toString(16).padStart(2, '0').toUpperCase()}`;
      }
    } else {
      escaped += ch;
    }
  }
  return `^FH_^FD${escaped}^FS`;
}

function decodeField(data: string, hexIndicator: string | null): string {
  if (hexIndicator === null) return data;
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  let rawStart = 0;
  for (let i = 0; i < data.length;) {
    if (data[i] === hexIndicator && i + 2 < data.length && /^[0-9a-fA-F]{2}$/.test(data.slice(i + 1, i + 3))) {
      for (const byte of encoder.encode(data.slice(rawStart, i))) bytes.push(byte);
      bytes.push(parseInt(data.slice(i + 1, i + 3), 16));
      i += 3;
      rawStart = i;
    } else {
      i += 1;
    }
  }
  for (const byte of encoder.encode(data.slice(rawStart))) bytes.push(byte);
  return new TextDecoder().decode(Uint8Array.from(bytes));
}

const barcodeCommands: Record<string, string> = { '128': 'BC', '39': 'B3' };
const barcodeFromZpl: Record<string, string> = { '^BC': '128', '^B3': '39' };

function isCustomFont(font: string): boolean {
  return !(font in DOT_FONTS) && !/^[0-9]$/.test(font);
}

function fontCommand(
  font: string,
  rotation: number,
  height: number,
  width: number,
  omitOrient = false,
  slot?: string,
): string {
  const orient = omitOrient ? '' : orientation(rotation);
  if (slot) return `^A${slot}${orient},${height},${width}`;
  if (/^[0-9]$/.test(font)) return `^A${font}${orient},${height},${width}`;
  return `^A@${orient},${height},${width},${font}`;
}

function baseCell(font: string, dpi: number): [number, number] {
  return DOT_FONTS[font] ?? [dpi * 3 / 25.4, dpi * 3 / 25.4];
}

/** 由 ZPL 字号点值反推 TSPL 字体与倍增；命名/自定义字体保持原名。 */
function inferFontAndMult(
  hinted: string,
  width: number,
  height: number,
  dpi: number,
): { font: string; xMult: number; yMult: number } {
  const ratio = (value: number, base: number) => Math.max(0.05, value / Math.max(1, base));

  // ZPL 直接指定内置数字字体时保持该字体，按目标宽高反推整数倍增。
  if (hinted && /^[1-5]$/.test(hinted)) {
    const [bw, bh] = DOT_FONTS[hinted];
    return {
      font: hinted,
      xMult: Math.max(1, Math.round((width || height) / bw) || 1),
      yMult: Math.max(1, Math.round((height || width) / bh) || 1),
    };
  }

  // ^CW 映射出的 TTF / 点阵名：保留绝对字号，用小数倍增，避免 55→48、60→72。
  if (hinted && !/^[0-5]$/.test(hinted)) {
    const [bw, bh] = baseCell(hinted, dpi);
    return {
      font: hinted,
      xMult: ratio(width || height || bw, bw),
      yMult: ratio(height || width || bh, bh),
    };
  }

  const candidates = new Map<string, [number, number]>();
  for (const [font, size] of Object.entries(DOT_FONTS)) candidates.set(font, size);
  if (hinted) candidates.set(hinted, baseCell(hinted, dpi));

  let best: { font: string; xMult: number; yMult: number; err: number; prefer: number } | null = null;
  for (const [font, [bw, bh]] of candidates) {
    if (bw <= 0 || bh <= 0) continue;
    const xMult = Math.max(1, Math.round(width / bw));
    const yMult = Math.max(1, Math.round(height / bh));
    const err = Math.abs(xMult * bw - width) + Math.abs(yMult * bh - height);
    const prefer = font === hinted ? 0
      : /^[0-5]$/.test(font) ? 1
      : /^T(SS|ST).*\.BF2$/i.test(font) ? 2
      : 3;
    if (!best || err < best.err || (err === best.err && prefer < best.prefer)) {
      best = { font, xMult, yMult, err, prefer };
    }
  }
  if (best && best.err <= 1) return { font: best.font, xMult: best.xMult, yMult: best.yMult };

  const font = hinted || '0';
  const [bw, bh] = baseCell(font, dpi);
  return {
    font,
    xMult: Math.max(1, Math.round(width / bw) || 1),
    yMult: Math.max(1, Math.round(height / bh) || 1),
  };
}


/** ZPL ^FO = 旋转后包围盒左上角；TSPL/画布坐标 = 绕原点顺时针旋转的支点。 */
function foToPivot(foX: number, foY: number, w: number, h: number, rotation: number): { x: number; y: number } {
  const r = ((rotation % 360) + 360) % 360;
  if (r === 90) return { x: foX + h, y: foY };
  if (r === 180) return { x: foX + w, y: foY + h };
  if (r === 270) return { x: foX, y: foY + w };
  return { x: foX, y: foY };
}

function pivotToFo(px: number, py: number, w: number, h: number, rotation: number): { x: number; y: number } {
  const r = ((rotation % 360) + 360) % 360;
  if (r === 90) return { x: px - h, y: py };
  if (r === 180) return { x: px - w, y: py - h };
  if (r === 270) return { x: px, y: py - w };
  return { x: px, y: py };
}

/** 用 ZPL 字号估算未旋转宽高（点），供 FO↔支点换算。 */
function estimateZplTextBox(content: string, charW: number, charH: number): { w: number; h: number } {
  const glyphs = Math.max(1, Array.from(content).length);
  return { w: Math.max(charW, glyphs * Math.max(1, charW)), h: Math.max(1, charH) };
}

function estimateZplQrBox(cell: number, content = '0', ecc = 'M'): { w: number; h: number } {
  const dynamic = /%[A-Za-z_][A-Za-z0-9_]*%/.test(content);
  const s = qrDotSize(content, cell, ecc, dynamic ? 2 : 1);
  return { w: s, h: s };
}

function estimateZplBarcodeBox(content: string, height: number, narrow: number, humanReadable: boolean, dpi: number): { w: number; h: number } {
  return {
    w: Math.max(10, content.length * narrow * 11 * 0.85),
    h: height + (humanReadable ? Math.round(dpi * 3 / 25.4) : 0),
  };
}

function fmtMult(value: number): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '1';
  return String(Math.round(n * 1000) / 1000);
}

function q(value: string): string {
  return `"${value.replace(/"/g, "'").replace(/\r\n|\r|\n/g, (nl) => (nl === '\r' ? '\\[R]' : '\\[L]'))}"`;
}

/** 自研分词：^A0/^A@/^B3 等把方向字母留在参数里，字段原文进 rawParams。 */
export function tokenizeZpl(src: string): { commands: ZplCommand[]; widthDots: number; heightDots: number } {
  const commands: ZplCommand[] = [];
  const text = String(src).replace(/\r\n?/g, '\n');
  let i = 0;
  while (i < text.length) {
    const marker = text[i];
    if (marker !== '^' && marker !== '~') { i += 1; continue; }
    i += 1;
    let name = '';
    if (i < text.length && /[A-Za-z]/.test(text[i])) {
      name += text[i++].toUpperCase();
      if (name === 'A' && i < text.length && (text[i] === '@' || /[0-9]/.test(text[i]))) {
        name += text[i++];
      } else if (i < text.length && /[A-Za-z]/.test(text[i])) {
        name += text[i++].toUpperCase();
      } else if (name === 'B' && i < text.length && /[0-9]/.test(text[i])) {
        name += text[i++];
      }
    }
    const rawStart = i;
    while (i < text.length && text[i] !== '^' && text[i] !== '~') i += 1;
    const rawParams = text.slice(rawStart, i).replace(/\n/g, '').trim();
    const params = rawParams === '' ? [] : rawParams.split(',').map((part) => part.trim());
    commands.push({ code: `^${name}`, rawParams, params });
  }
  const widthDots = Number(commands.find((c) => c.code === '^PW')?.params[0]) || 0;
  const heightDots = Number(commands.find((c) => c.code === '^LL')?.params[0]) || 0;
  return { commands, widthDots, heightDots };
}

/** Convert the editable label to ZPL II. Warnings identify fields without a faithful mapping. */
export function generateZPL(label: LabelSettings, elements: LabelElement[]): ZplResult {
  const warnings: string[] = [];
  const oriented = elements.filter((el) => el.type === 'text' || el.type === 'barcode' || el.type === 'qrcode');
  const rotations = oriented.map((el) => el.rotation ?? 0);
  const pageRotation = oriented.length > 0 && rotations.every((r) => r === rotations[0]) ? rotations[0] : null;
  const omitOrient = pageRotation !== null;

  const fontSlots = new Map<string, string>();
  for (const el of elements) {
    if (el.type !== 'text' || !isCustomFont(el.font) || fontSlots.has(el.font)) continue;
    if (fontSlots.size >= 9) continue;
    fontSlots.set(el.font, String(fontSlots.size + 1));
  }

  const lines = ['^XA'];
  if (pageRotation !== null) lines.push(`^FW${orientation(pageRotation)}`);
  for (const [name, slot] of fontSlots) lines.push(`^CW${slot},E:${name}`);
  lines.push(
    '^CI28',
    `^PW${mm2d(label.width, label.dpi)}`,
    `^LL${mm2d(label.height, label.dpi)}`,
    `^LS${dot(label.printOffsetX)}`,
    `^LT${dot(label.printOffsetY)}`,
    `^PR${label.speed}`,
    `^MD${label.density - 10}`,
  );
  if (label.gap > 0) warnings.push('标签间隙需在 ZPL 打印机的介质校准中设置。');
  if (label.direction !== 0) warnings.push('打印方向需要在 ZPL 打印机中核对。');

  for (const [index, el] of elements.entries()) {
    const at = `第 ${index + 1} 个元素（${el.type}）`;
    const foAt = (w: number, h: number, rotation = 0) => {
      const fo = pivotToFo(el.x, el.y, w, h, rotation);
      return `^FO${dot(fo.x)},${dot(fo.y)}`;
    };
    const orientPart = omitOrient ? '' : orientation(el.rotation ?? 0);
    switch (el.type) {
      case 'text': {
        const font = DOT_FONTS[el.font];
        // ZPL 的 h/w 是字形坐标，旋转 90°/270° 时需按标签横纵放大互换回字形坐标
        const { sx, sy } = textGlyphScale(el);
        const height = dot((font?.[1] ?? label.dpi * 3 / 25.4) * sy);
        const width = dot((font?.[0] ?? label.dpi * 3 / 25.4) * sx);
        if (!font && el.font !== '0') warnings.push(`${at}：字体 ${el.font} 在 ZPL 中需打印机安装同名字体。`);
        if (/[^\x00-\x7f]/.test(el.content)) warnings.push(`${at}：非 ASCII 字符需打印机安装支持该字符的字体。`);
        const slot = fontSlots.get(el.font);
        if (!slot && isCustomFont(el.font)) warnings.push(`${at}：自定义字体超过 9 个，${el.font} 回退为 ^A@。`);
        const box = estimateZplTextBox(el.content, width, height);
        const origin = foAt(box.w, box.h, el.rotation ?? 0);
        lines.push(`${fontCommand(el.font, el.rotation ?? 0, height, width, omitOrient, slot)}${origin}${field(el.content)}`);
        break;
      }
      case 'barcode': {
        const command = barcodeCommands[el.codeType];
        if (!command) {
          warnings.push(`${at}：${el.codeType} 没有可靠的 ZPL 映射，已跳过。`);
          break;
        }
        const box = estimateZplBarcodeBox(el.content, el.height, el.narrow, el.humanReadable === 1, label.dpi);
        const origin = foAt(box.w, box.h, el.rotation ?? 0);
        lines.push(`^BY${dot(el.narrow)},${Math.max(2, Math.min(3, el.wide / el.narrow))},${dot(el.height)}`);
        lines.push(command === 'BC'
          ? `${origin}^BC${orientPart},${dot(el.height)},${el.humanReadable ? 'Y' : 'N'},N${field(el.content)}`
          : `${origin}^B3${orientPart},N,${dot(el.height)},${el.humanReadable ? 'Y' : 'N'},N${field(el.content)}`);
        break;
      }
      case 'qrcode': {
        const box = estimateZplQrBox(el.cellWidth, el.content, el.ecc);
        const fo = pivotToFo(el.x, el.y, box.w, box.h, el.rotation ?? 0);
        lines.push(`^FO${dot(fo.x)},${dot(fo.y)}^BQ${orientPart},2,${dot(el.cellWidth)}${field(`MM,A${el.content}`)}`);
        if (el.ecc !== 'M') warnings.push(`${at}：ZPL 自动二维码纠错级别由打印机决定，无法固定为 ${el.ecc}。`);
        break;
      }
      case 'line':
      case 'block': {
        const origin = `^FO${dot(el.x)},${dot(el.y)}`;
        lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.height)},B,0^FS`);
        break;
      }
      case 'box': {
        const origin = `^FO${dot(el.x)},${dot(el.y)}`;
        lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.thickness)},B,0^FS`);
        break;
      }
      case 'ellipse': {
        const origin = `^FO${dot(el.x)},${dot(el.y)}`;
        lines.push(`${origin}^GE${dot(el.width)},${dot(el.height)},${dot(el.thickness)}^FS`);
        break;
      }
      case 'circle': {
        const origin = `^FO${dot(el.x)},${dot(el.y)}`;
        lines.push(`${origin}^GC${dot(el.diameter)},${dot(el.thickness)}^FS`);
        break;
      }
      case 'reverse': {
        const origin = `^FO${dot(el.x)},${dot(el.y)}`;
        lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.height)},B,0^FR^FS`);
        break;
      }
      case 'diagonal': {
        const origin = `^FO${dot(el.x)},${dot(el.y)}`;
        lines.push(`${origin}^GD${dot(el.width)},${dot(el.height)},${dot(el.thickness)},B,L^FS`);
        break;
      }
      case 'arc':
      case 'image':
      case 'barcode2d':
        warnings.push(`${at}：${el.type === 'image'
          ? el.format === 'BITMAP' ? 'BITMAP 原始点阵暂不支持转换为 ZPL' : '图片只保存了打印机中的文件名，没有可转换的图像数据'
          : '没有可靠的 ZPL 映射'}，已跳过。`);
        break;
    }
  }
  lines.push(`^PQ${label.copies}`, '^XZ');
  return { code: lines.join('\n'), warnings };
}

/** 将 ZPL II 转为可被本设计器解析的 TSPL；确认纸张尺寸时按 ^PW/^LL 等比缩放全部点数。 */
export function importZPL(code: string, dpi: number = 203, size?: { width: number; height: number }): ZplImportResult {
  const warnings: string[] = [];
  const parsed = tokenizeZpl(code);
  const scale = size && parsed.widthDots > 0 ? size.width * dpi / (25.4 * parsed.widthDots)
    : size && parsed.heightDots > 0 ? size.height * dpi / (25.4 * parsed.heightDots)
    : 1;
  const widthDots = (parsed.widthDots || mm2d(60, dpi)) * scale;
  const heightDots = (parsed.heightDots || mm2d(40, dpi)) * scale;
  let x = 0, y = 0;
  let font = '0';
  let rotation = 0;
  let charH = 24;
  let charW = 24;
  let hexIndicator: string | null = null;
  let narrow = 2;
  let ratio = 3;
  let byHeight = 72;
  let speed = 4;
  let density = 10;
  let copies = 1;
  let offsetX = 0;
  let offsetY = 0;
  let fieldOrientation = 0;
  const fontMap = new Map<string, string>();
  let pending: null | { kind: 'text' | 'barcode' | 'qrcode'; code?: string; qrRotation?: number } = null;

  const lines: string[] = [
    `SIZE ${fmt(size?.width ?? d2mm(widthDots, dpi))} mm,${fmt(size?.height ?? d2mm(heightDots, dpi))} mm`,
    'GAP 3 mm,0 mm',
  ];

  const flushDefaults = () => {
    lines.push(`SPEED ${speed}`);
    lines.push(`DENSITY ${density}`);
    lines.push('DIRECTION 0');
    lines.push(`REFERENCE ${dot(offsetX)},${dot(offsetY)}`);
    lines.push('CLS');
  };
  let headerDone = false;
  const ensureHeader = () => {
    if (headerDone) return;
    flushDefaults();
    headerDone = true;
  };

  for (const cmd of parsed.commands) {
    const codeName = cmd.code.toUpperCase();
    const p = cmd.params;

    if (codeName === '^PW' || codeName === '^LL' || codeName === '^XA' || codeName === '^XZ') continue;
    if (codeName === '^PR') { speed = Number(p[0]) || speed; continue; }
    if (codeName === '^MD') { density = (Number(p[0]) || 0) + 10; continue; }
    if (codeName === '^PQ') { copies = Number(p[0]) || copies; continue; }
    if (codeName === '^LS') { offsetX = (Number(p[0]) || 0) * scale; continue; }
    if (codeName === '^LT') { offsetY = (Number(p[0]) || 0) * scale; continue; }
    if (codeName === '^LH' || codeName === '^MN') continue;
    if (codeName === '^CI' || codeName === '^FS' || codeName === '^FX' || codeName === '^FR') {
      if (codeName !== '^FR') hexIndicator = null;
      continue;
    }

    if (codeName === '^FW') {
      fieldOrientation = rotationOf(p[0]);
      continue;
    }

    if (codeName === '^CW') {
      const slot = (p[0] ?? '').trim();
      const name = cleanFontName(p[1] ?? '');
      if (slot && name) fontMap.set(slot, name);
      continue;
    }

    if (codeName === '^FO' || codeName === '^FT') {
      x = (Number(p[0]) || 0) * scale;
      y = (Number(p[1]) || 0) * scale;
      continue;
    }

    if (codeName === '^BY') {
      narrow = Number(p[0]) ? Math.max(1, Math.round(Number(p[0]) * scale)) : narrow;
      ratio = Number(p[1]) || ratio;
      byHeight = Number(p[2]) ? Number(p[2]) * scale : byHeight;
      continue;
    }

    if (codeName === '^FH') { hexIndicator = cmd.rawParams[0] || '_'; continue; }

    if (codeName === '^A@') {
      const sized = parseOrientSize(p, fieldOrientation);
      rotation = sized.rotation;
      charH = sized.height ? sized.height * scale : charH;
      charW = sized.width ? sized.width * scale : charW;
      font = sized.rest[0] || font;
      pending = { kind: 'text' };
      continue;
    }

    if (/^\^A/.test(codeName)) {
      const slot = codeName.length > 2 ? codeName.slice(2) : '0';
      const sized = parseOrientSize(p, fieldOrientation);
      rotation = sized.rotation;
      charH = sized.height ? sized.height * scale : charH;
      charW = sized.width ? sized.width * scale : charW;
      font = fontMap.get(slot) || slot || '0';
      pending = { kind: 'text' };
      continue;
    }


    if (codeName in barcodeFromZpl) {
      if (isOrient(p[0])) {
        rotation = rotationOf(p[0]);
        byHeight = Number(p[1]) ? Number(p[1]) * scale : byHeight;
        pending = { kind: 'barcode', code: `${barcodeFromZpl[codeName]}:${p[2] ?? 'Y'}` };
      } else {
        const nums = p[0] === '' ? p.slice(1) : p;
        rotation = fieldOrientation;
        byHeight = Number(nums[0]) ? Number(nums[0]) * scale : byHeight;
        pending = { kind: 'barcode', code: `${barcodeFromZpl[codeName]}:${nums[1] ?? 'Y'}` };
      }
      continue;
    }

    if (codeName === '^BQ') {
      // ^BQ 的方向缺省时继承 ^FW；旋转后的二维码需要按最终模块数补偿锚点。
      const nums = isOrient(p[0]) ? p.slice(1) : (p[0] === '' ? p.slice(1) : p);
      const cell = Math.max(1, Math.min(10, Math.round((Number(nums[1]) || 4) * scale)));
      const ecc = /^[HQML]$/i.test(nums[2] ?? '') ? (nums[2] ?? 'M').toUpperCase() : 'M';
      const qrRotation = isOrient(p[0]) ? rotationOf(p[0]) : fieldOrientation;
      pending = { kind: 'qrcode', code: `${cell}:${ecc}`, qrRotation };
      continue;
    }

    if (codeName === '^GB') {
      ensureHeader();
      const w = (Number(p[0]) || 0) * scale;
      const h = (Number(p[1]) || 0) * scale;
      const t = (Number(p[2]) || 1) * scale;
      if (t >= Math.min(w, h) && Math.min(w, h) > 0) {
        lines.push(`BAR ${dot(x)},${dot(y)},${dot(w)},${dot(h)}`);
      } else {
        lines.push(`BOX ${dot(x)},${dot(y)},${dot(x + w)},${dot(y + h)},${dot(t)}`);
      }
      continue;
    }

    if (codeName === '^GE') {
      ensureHeader();
      lines.push(`ELLIPSE ${dot(x)},${dot(y)},${dot((Number(p[0]) || 0) * scale)},${dot((Number(p[1]) || 0) * scale)},${dot((Number(p[2]) || 1) * scale)}`);
      continue;
    }

    if (codeName === '^GC') {
      ensureHeader();
      lines.push(`CIRCLE ${dot(x)},${dot(y)},${dot((Number(p[0]) || 0) * scale)},${dot((Number(p[1]) || 1) * scale)}`);
      continue;
    }

    if (codeName === '^GD') {
      ensureHeader();
      lines.push(`DIAGONAL ${dot(x)},${dot(y)},${dot((Number(p[0]) || 0) * scale)},${dot((Number(p[1]) || 0) * scale)},${dot((Number(p[2]) || 1) * scale)}`);
      continue;
    }

    if (codeName === '^FD' || codeName === '^FV' || codeName === '^SN') {
      ensureHeader();
      const raw = cmd.rawParams ?? p.join(',') ?? '';
      const content = decodeField(raw, hexIndicator);
      hexIndicator = null;
      if (!pending) {
        warnings.push(`缺少字体/条码前缀的字段已跳过：${content.slice(0, 32)}`);
        continue;
      }
      if (pending.kind === 'text') {
        const mapped = inferFontAndMult(font, charW, charH, dpi);
        if (mapped.font !== font && font === '0') {
          warnings.push(`字段「${content.slice(0, 16)}」按字号点值推断为字体 ${mapped.font}（原 ZPL 为 ^A0）。`);
        }
        // ZPL 的 h/w 是字形坐标；TSPL 放大按标签横纵生效，旋转 90°/270° 时互换
        const r = ((rotation % 360) + 360) % 360;
        const quarterTurn = r === 90 || r === 270;
        const xMult = quarterTurn ? mapped.yMult : mapped.xMult;
        const yMult = quarterTurn ? mapped.xMult : mapped.yMult;
        const box = estimateZplTextBox(content, charW, charH);
        const pivot = foToPivot(x, y, box.w, box.h, rotation);
        lines.push(`TEXT ${dot(pivot.x)},${dot(pivot.y)},${q(mapped.font)},${rotation},${fmtMult(xMult)},${fmtMult(yMult)},${q(content)}`);
      } else if (pending.kind === 'barcode') {
        const [codeType, readable] = (pending.code ?? '128:Y').split(':');
        const wide = Math.max(narrow + 1, Math.round(narrow * ratio));
        const box = estimateZplBarcodeBox(content, byHeight, narrow, readable === 'Y', dpi);
        const pivot = foToPivot(x, y, box.w, box.h, rotation);
        lines.push(`BARCODE ${dot(pivot.x)},${dot(pivot.y)},${q(codeType)},${dot(byHeight)},${readable === 'Y' ? 1 : 0},${rotation},${dot(narrow)},${dot(wide)},${q(content)}`);
      } else if (pending.kind === 'qrcode') {
        const [cellText, eccHint] = (pending.code ?? '4:M').split(':');
        const cell = Number(cellText) || 4;
        const fromField = content.match(/^([HQML])/i)?.[1]?.toUpperCase();
        const ecc = fromField || eccHint || 'M';
        const payload = cleanQrPayload(content);
        const dynamic = /%[A-Za-z_][A-Za-z0-9_]*%/.test(payload);
        // 动态值未知；按实测模板至少预留 Version 2，再按 ^FD 长度扩展更大的版本。
        const size = qrDotSize(dynamic ? content : payload, cell, ecc, dynamic ? 2 : 1);
        const qrRotation = pending.qrRotation ?? 0;
        if (dynamic && qrRotation !== 0) warnings.push(`二维码「${payload.slice(0, 24)}」含动态变量：按至少 Version 2 估算边长，实际值改变 QR 版本时需重新核对 X 坐标。`);
        const pivot = foToPivot(x, y, size, size, qrRotation);
        lines.push(`QRCODE ${dot(pivot.x)},${dot(pivot.y)},${ecc},${dot(cell)},A,${qrRotation},M2,S7,${q(payload)}`);
      }
      pending = null;
      continue;
    }

    if (codeName.startsWith('^B')) {
      warnings.push(`暂不支持导入的条码指令 ${codeName}，已跳过`);
      pending = null;
    }
  }

  if (!headerDone) flushDefaults();
  lines.push(`PRINT ${copies},1`);
  return { text: lines.join('\n'), warnings };
}
