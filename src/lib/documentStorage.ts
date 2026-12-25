import type { BitmapMode, LabelElement, LabelSettings } from '../types';
import { DEFAULT_LABEL } from '../defaults';
import { newId } from './id';
import { invertBitmapHex, MAX_BITMAP_SOURCE_CHARS, sanitizeBitmapHex } from './bitmap';

export interface StoredDocument {
  label: LabelSettings;
  elements: LabelElement[];
}

const STORAGE_KEY = 'tspl:document';

type Raw = Record<string, unknown>;

const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const num = (raw: Raw, key: string): number | null => {
  const value = raw[key];
  return finite(value) ? value : null;
};
const str = (raw: Raw, key: string): string | null => {
  const value = raw[key];
  return typeof value === 'string' ? value : null;
};

function labelField(raw: Raw, key: keyof LabelSettings, valid: (n: number) => boolean): number {
  const value = raw[key];
  return finite(value) && valid(value) ? value : DEFAULT_LABEL[key];
}

function parseLabel(value: unknown): LabelSettings {
  const raw = isRecord(value) ? value : {};
  return {
    width: labelField(raw, 'width', (n) => n > 0),
    height: labelField(raw, 'height', (n) => n > 0),
    gap: labelField(raw, 'gap', (n) => n >= 0),
    printOffsetX: labelField(raw, 'printOffsetX', () => true),
    printOffsetY: labelField(raw, 'printOffsetY', () => true),
    speed: labelField(raw, 'speed', (n) => n > 0),
    density: labelField(raw, 'density', (n) => n >= 0),
    direction: labelField(raw, 'direction', (n) => n === 0 || n === 1),
    copies: labelField(raw, 'copies', (n) => n > 0),
    dpi: labelField(raw, 'dpi', (n) => n > 0),
  };
}

/**
 * 校验单个元素并重建。ID 仅用于会话内的选择与 React key，
 * 加载时重新分配，避免与后续导入/新增元素的 ID 冲突。
 */
function parseElement(value: unknown): LabelElement | null {
  if (!isRecord(value)) return null;
  const x = num(value, 'x');
  const y = num(value, 'y');
  if (x === null || y === null) return null;

  const rotation = num(value, 'rotation');
  const base = { id: newId(), x, y, ...(rotation !== null ? { rotation } : {}) };
  const field = (key: string) => num(value, key);
  const text = (key: string) => str(value, key);

  switch (value.type) {
    case 'text': {
      const font = text('font');
      const xMult = field('xMult');
      const yMult = field('yMult');
      const content = text('content');
      if (font === null || xMult === null || yMult === null || content === null) return null;
      return { ...base, type: 'text', font, xMult, yMult, content };
    }
    case 'barcode': {
      const codeType = text('codeType');
      const height = field('height');
      const humanReadable = field('humanReadable');
      const narrow = field('narrow');
      const wide = field('wide');
      const content = text('content');
      if (codeType === null || height === null || humanReadable === null ||
          narrow === null || wide === null || content === null) return null;
      return { ...base, type: 'barcode', codeType, height, humanReadable, narrow, wide, content };
    }
    case 'qrcode': {
      const ecc = text('ecc');
      const cellWidth = field('cellWidth');
      const content = text('content');
      if (ecc === null || cellWidth === null || content === null) return null;
      const model = text('model');
      const mask = text('mask');
      const minVersion = field('minVersion');
      return {
        ...base, type: 'qrcode', ecc, cellWidth, content,
        ...(model !== null ? { model } : {}),
        ...(mask !== null ? { mask } : {}),
        ...(minVersion !== null ? { minVersion } : {}),
      };
    }
    case 'line': {
      const width = field('width');
      const height = field('height');
      if (width === null || height === null) return null;
      return { ...base, type: 'line', width, height };
    }
    case 'box': {
      const width = field('width');
      const height = field('height');
      const thickness = field('thickness');
      if (width === null || height === null || thickness === null) return null;
      return { ...base, type: 'box', width, height, thickness };
    }
    case 'ellipse': {
      const width = field('width');
      const height = field('height');
      const thickness = field('thickness');
      if (width === null || height === null || thickness === null) return null;
      return { ...base, type: 'ellipse', width, height, thickness };
    }
    case 'circle': {
      const diameter = field('diameter');
      const thickness = field('thickness');
      if (diameter === null || thickness === null) return null;
      return { ...base, type: 'circle', diameter, thickness };
    }
    case 'arc': {
      const width = field('width');
      const height = field('height');
      const startAngle = field('startAngle');
      const sweepAngle = field('sweepAngle');
      const thickness = field('thickness');
      if (width === null || height === null || startAngle === null ||
          sweepAngle === null || thickness === null) return null;
      return { ...base, type: 'arc', width, height, startAngle, sweepAngle, thickness };
    }
    case 'block': {
      const width = field('width');
      const height = field('height');
      if (width === null || height === null) return null;
      return { ...base, type: 'block', width, height };
    }
    case 'reverse': {
      const width = field('width');
      const height = field('height');
      if (width === null || height === null) return null;
      return { ...base, type: 'reverse', width, height };
    }
    case 'diagonal': {
      const width = field('width');
      const height = field('height');
      const thickness = field('thickness');
      if (width === null || height === null || thickness === null) return null;
      return { ...base, type: 'diagonal', width, height, thickness };
    }
    case 'image': {
      const fileName = text('fileName');
      const width = field('width');
      const height = field('height');
      const format = text('format');
      if (width === null || height === null ||
          (format !== 'BMP' && format !== 'PCX' && format !== 'BITMAP')) return null;
      if (format === 'BITMAP') {
        const mode = field('bitmapMode');
        const source = text('bitmapSource');
        const validSource = source && source.length <= MAX_BITMAP_SOURCE_CHARS && /^data:image\/(png|jpeg|jpg|webp|gif|bmp);base64,/i.test(source)
          ? source : undefined;
        return {
          ...base, type: 'image', fileName: fileName ?? '', width, height, format,
          bitmapData: sanitizeBitmapHex(text('bitmapData') ?? ''),
          bitmapMode: (mode === 1 || mode === 2 ? mode : 0) as BitmapMode,
          ...(validSource ? { bitmapSource: validSource } : {}),
        };
      }
      if (fileName === null) return null;
      return { ...base, type: 'image', fileName, width, height, format };
    }
    case 'barcode2d': {
      const codeType = text('codeType');
      const width = field('width');
      const height = field('height');
      const content = text('content');
      if ((codeType !== 'PDF417' && codeType !== 'DMATRIX' && codeType !== 'AZTEC' && codeType !== 'MAXICODE') ||
          width === null || height === null || content === null) return null;
      return { ...base, type: 'barcode2d', codeType, width, height, content };
    }
    default:
      return null;
  }
}

/** 缓存版本：v2 起 BITMAP 点阵按 TSPL 约定 0=黑点、1=白点存储 */
const DOCUMENT_VERSION = 2;

export function encodeDocument(document: StoredDocument): string {
  return JSON.stringify({ version: DOCUMENT_VERSION, label: document.label, elements: document.elements });
}

/** v1 缓存的 BITMAP 点阵按旧极性（1=黑点）存储，加载时取反迁移 */
const migrateBitmapPolarity = (el: LabelElement): LabelElement =>
  el.type === 'image' && el.format === 'BITMAP'
    ? { ...el, bitmapData: invertBitmapHex(el.bitmapData) }
    : el;

/** 解析本地缓存的标签配置；无缓存、JSON 损坏或结构不可用时返回 null */
export function decodeDocument(raw: string | null): StoredDocument | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || !Array.isArray(value.elements)) return null;
    const elements = value.elements.map(parseElement).filter((el): el is LabelElement => el !== null);
    const version = finite(value.version) ? value.version : 1;
    return {
      label: parseLabel(value.label),
      elements: version < DOCUMENT_VERSION ? elements.map(migrateBitmapPolarity) : elements,
    };
  } catch {
    return null;
  }
}

export function loadDocument(): StoredDocument | null {
  try {
    return decodeDocument(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveDocument(document: StoredDocument): void {
  try {
    localStorage.setItem(STORAGE_KEY, encodeDocument(document));
  } catch { /* 存储不可用或已满时仅保留本次会话 */ }
}
