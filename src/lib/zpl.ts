import type { LabelElement, LabelSettings } from '../types';
import { DOT_FONTS } from './fonts';
import { d2mm, fmt, mm2d } from './units';
import { qrDotSize } from './tspl';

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
  return content.match(/^LA,(.+)$/i)?.[1]
    ?? content.match(/^.{1,3},A,?(.+)$/i)?.[1]
    ?? content.match(/^[^,]+,(.+)$/)?.[1]
    ?? content;
}

// ^FH decodes hexadecimal UTF-8 bytes. Escape every byte so data cannot inject ZPL
// commands, and underscores cannot accidentally become hexadecimal escape prefixes.
function field(value: string): string {
  return `^FH^FD${Array.from(new TextEncoder().encode(value), (byte) => `_${byte.toString(16).padStart(2, '0').toUpperCase()}`).join('')}^FS`;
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

function fontCommand(font: string, rotation: number, height: number, width: number): string {
  const orient = orientation(rotation);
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
      : font === 'TSS24.BF2' ? 2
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
  const s = qrDotSize(content, cell, ecc);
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
  return `"${value.replace(/"/g, "'")}"`;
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
    const foAt = (w: number, h: number, rotation = 0) => {
      const fo = pivotToFo(el.x, el.y, w, h, rotation);
      return `^FO${dot(fo.x)},${dot(fo.y)}`;
    };
    switch (el.type) {
      case 'text': {
        const font = DOT_FONTS[el.font];
        const height = dot((font?.[1] ?? label.dpi * 3 / 25.4) * el.yMult);
        const width = dot((font?.[0] ?? label.dpi * 3 / 25.4) * el.xMult);
        if (!font) warnings.push(`${at}：字体 ${el.font} 在 ZPL 中需打印机安装同名字体。`);
        if (/[^\x00-\x7f]/.test(el.content)) warnings.push(`${at}：非 ASCII 字符需打印机安装支持该字符的字体。`);
        const box = estimateZplTextBox(el.content, width, height);
        const origin = foAt(box.w, box.h, el.rotation ?? 0);
        lines.push(`${origin}${fontCommand(el.font, el.rotation ?? 0, height, width)}${field(el.content)}`);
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
          ? `${origin}^BC${orientation(el.rotation)},${dot(el.height)},${el.humanReadable ? 'Y' : 'N'},N${field(el.content)}`
          : `${origin}^B3${orientation(el.rotation)},N,${dot(el.height)},${el.humanReadable ? 'Y' : 'N'},N${field(el.content)}`);
        break;
      }
      case 'qrcode': {
        const box = estimateZplQrBox(el.cellWidth, el.content, el.ecc);
        const origin = foAt(box.w, box.h, el.rotation ?? 0);
        lines.push(`${origin}^BQN,2,${dot(el.cellWidth)}${field(`LA,${el.content}`)}`);
        if (el.rotation) warnings.push(`${at}：ZPL 二维码不支持此旋转角度。`);
        if (el.ecc !== 'M') warnings.push(`${at}：ZPL 自动二维码纠错级别由打印机决定，无法固定为 ${el.ecc}。`);
        break;
      }
      case 'line':
      case 'block': {
        const origin = `^FO${dot(el.x)},${dot(el.y)}`;
        lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.height)}^FS`);
        break;
      }
      case 'box': {
        const origin = `^FO${dot(el.x)},${dot(el.y)}`;
        lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.thickness)}^FS`);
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
        lines.push(`${origin}^GB${dot(el.width)},${dot(el.height)},${dot(el.height)}^FR^FS`);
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
        warnings.push(`${at}：${el.type === 'image' ? '图片只保存了打印机中的文件名，没有可转换的图像数据' : '没有可靠的 ZPL 映射'}，已跳过。`);
        break;
    }
  }
  lines.push(`^PQ${label.copies}`, '^XZ');
  return { code: lines.join('\n'), warnings };
}

/** 将 ZPL II 转为可被本设计器解析的 TSPL；保留字体、旋转与由字号反推的倍增。 */
export function importZPL(code: string, dpi: number = 203): ZplImportResult {
  const warnings: string[] = [];
  const parsed = tokenizeZpl(code);
  const widthDots = parsed.widthDots || mm2d(60, dpi);
  const heightDots = parsed.heightDots || mm2d(40, dpi);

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
  let pending: null | { kind: 'text' | 'barcode' | 'qrcode'; code?: string } = null;

  const lines: string[] = [
    `SIZE ${fmt(d2mm(widthDots, dpi))} mm,${fmt(d2mm(heightDots, dpi))} mm`,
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
    if (codeName === '^LS') { offsetX = Number(p[0]) || 0; continue; }
    if (codeName === '^LT') { offsetY = Number(p[0]) || 0; continue; }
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
      x = Number(p[0]) || 0;
      y = Number(p[1]) || 0;
      continue;
    }

    if (codeName === '^BY') {
      narrow = Number(p[0]) || narrow;
      ratio = Number(p[1]) || ratio;
      byHeight = Number(p[2]) || byHeight;
      continue;
    }

    if (codeName === '^FH') { hexIndicator = cmd.rawParams[0] || '_'; continue; }

    if (codeName === '^A@') {
      const sized = parseOrientSize(p, fieldOrientation);
      rotation = sized.rotation;
      charH = sized.height || charH;
      charW = sized.width || charW;
      font = sized.rest[0] || font;
      pending = { kind: 'text' };
      continue;
    }

    if (/^\^A/.test(codeName)) {
      const slot = codeName.length > 2 ? codeName.slice(2) : '0';
      const sized = parseOrientSize(p, fieldOrientation);
      rotation = sized.rotation;
      charH = sized.height || charH;
      charW = sized.width || charW;
      font = fontMap.get(slot) || slot || '0';
      pending = { kind: 'text' };
      continue;
    }


    if (codeName in barcodeFromZpl) {
      if (isOrient(p[0])) {
        rotation = rotationOf(p[0]);
        byHeight = Number(p[1]) || byHeight;
        pending = { kind: 'barcode', code: `${barcodeFromZpl[codeName]}:${p[2] ?? 'Y'}` };
      } else {
        const nums = p[0] === '' ? p.slice(1) : p;
        rotation = fieldOrientation;
        byHeight = Number(nums[0]) || byHeight;
        pending = { kind: 'barcode', code: `${barcodeFromZpl[codeName]}:${nums[1] ?? 'Y'}` };
      }
      continue;
    }

    if (codeName === '^BQ') {
      // ^BQa,b,c,d → a 方向(仅定位用) / b 型号 / c 模块放大 / d 纠错；FO 即符号左上，不做文字那种支点换算。
      const nums = isOrient(p[0]) ? p.slice(1) : (p[0] === '' ? p.slice(1) : p);
      const cell = Math.max(1, Math.min(10, Number(nums[1]) || 4));
      const ecc = /^[HQML]$/i.test(nums[2] ?? '') ? (nums[2] ?? 'M').toUpperCase() : 'M';
      rotation = 0;
      pending = { kind: 'qrcode', code: `${cell}:${ecc}` };
      continue;
    }

    if (codeName === '^GB') {
      ensureHeader();
      const w = Number(p[0]) || 0;
      const h = Number(p[1]) || 0;
      const t = Number(p[2]) || 1;
      if (t >= Math.min(w, h) && Math.min(w, h) > 0) {
        lines.push(`BAR ${dot(x)},${dot(y)},${dot(w)},${dot(h)}`);
      } else {
        lines.push(`BOX ${dot(x)},${dot(y)},${dot(x + w)},${dot(y + h)},${dot(t)}`);
      }
      continue;
    }

    if (codeName === '^GE') {
      ensureHeader();
      lines.push(`ELLIPSE ${dot(x)},${dot(y)},${dot(Number(p[0]) || 0)},${dot(Number(p[1]) || 0)},${dot(Number(p[2]) || 1)}`);
      continue;
    }

    if (codeName === '^GC') {
      ensureHeader();
      lines.push(`CIRCLE ${dot(x)},${dot(y)},${dot(Number(p[0]) || 0)},${dot(Number(p[1]) || 1)}`);
      continue;
    }

    if (codeName === '^GD') {
      ensureHeader();
      lines.push(`DIAGONAL ${dot(x)},${dot(y)},${dot(Number(p[0]) || 0)},${dot(Number(p[1]) || 0)},${dot(Number(p[2]) || 1)}`);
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
        const box = estimateZplTextBox(content, charW, charH);
        const pivot = foToPivot(x, y, box.w, box.h, rotation);
        lines.push(`TEXT ${dot(pivot.x)},${dot(pivot.y)},${q(mapped.font)},${rotation},${fmtMult(mapped.xMult)},${fmtMult(mapped.yMult)},${q(content)}`);
      } else if (pending.kind === 'barcode') {
        const [codeType, readable] = (pending.code ?? '128:Y').split(':');
        const wide = Math.max(narrow + 1, Math.round(narrow * ratio));
        const box = estimateZplBarcodeBox(content, byHeight, narrow, readable === 'Y', dpi);
        const pivot = foToPivot(x, y, box.w, box.h, rotation);
        lines.push(`BARCODE ${dot(pivot.x)},${dot(pivot.y)},${q(codeType)},${dot(byHeight)},${readable === 'Y' ? 1 : 0},${rotation},${dot(narrow)},${dot(wide)},${q(content)}`);
      } else if (pending.kind === 'qrcode') {
        const [cellText, eccHint] = (pending.code ?? '4:M').split(':');
        const cell = Number(cellText) || 4;
        // FD 前缀如 MM,A / QA, 优先取纠错级别；坐标保持 FO。
        const fromField = content.match(/^([HQML])/i)?.[1]?.toUpperCase();
        const ecc = fromField || eccHint || 'M';
        lines.push(`QRCODE ${dot(x)},${dot(y)},${ecc},${dot(cell)},A,0,${q(cleanQrPayload(content))}`);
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
