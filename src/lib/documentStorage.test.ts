import { expect, it, vi } from 'vitest';
import type { LabelElement, LabelSettings } from '../types';
import { DEFAULT_LABEL } from '../defaults';
import { decodeDocument, encodeDocument, loadDocument, saveDocument } from './documentStorage';

const label: LabelSettings = {
  width: 80, height: 50, gap: 2, printOffsetX: 12, printOffsetY: -4,
  speed: 6, density: 8, direction: 1, copies: 3, dpi: 300,
};

const elements: LabelElement[] = [
  { id: 'a', type: 'text', x: 1, y: 2, rotation: 90, font: 'TSS24.BF2', xMult: 2, yMult: 3, content: '名称 %order%' },
  { id: 'b', type: 'barcode', x: 10, y: 20, rotation: 0, codeType: '128', height: 60, humanReadable: 1, narrow: 2, wide: 3, content: '6901234567890' },
  { id: 'c', type: 'qrcode', x: 30, y: 40, rotation: 180, ecc: 'H', cellWidth: 5, model: 'M1', mask: 'S3', minVersion: 5, content: 'https://example.com' },
  { id: 'd', type: 'line', x: 5, y: 6, rotation: 0, width: 70, height: 3 },
  { id: 'e', type: 'box', x: 7, y: 8, rotation: 0, width: 40, height: 30, thickness: 2 },
  { id: 'f', type: 'ellipse', x: 9, y: 10, rotation: 0, width: 50, height: 25, thickness: 2 },
  { id: 'g', type: 'circle', x: 11, y: 12, rotation: 270, diameter: 18, thickness: 2 },
  { id: 'h', type: 'arc', x: 13, y: 14, rotation: 0, width: 60, height: 60, startAngle: 0, sweepAngle: 180, thickness: 2 },
  { id: 'i', type: 'block', x: 15, y: 16, rotation: 0, width: 20, height: 10 },
  { id: 'j', type: 'reverse', x: 17, y: 18, rotation: 0, width: 24, height: 12 },
  { id: 'k', type: 'diagonal', x: 19, y: 20, rotation: 0, width: 22, height: 14, thickness: 1 },
  { id: 'l', type: 'image', x: 21, y: 22, rotation: 0, fileName: 'LOGO.PCX', width: 30, height: 30, format: 'PCX' },
  { id: 'm', type: 'barcode2d', x: 23, y: 24, rotation: 0, codeType: 'DMATRIX', width: 44, height: 44, content: 'ABC' },
  { id: 'n', type: 'image', x: 25, y: 26, rotation: 0, fileName: '', width: 160, height: 80, format: 'BITMAP', bitmapData: 'FF00AA', bitmapMode: 2, bitmapSource: 'data:image/png;base64,AAA' },
];

const withoutId = ({ id: _id, ...rest }: LabelElement) => rest;

it('标签设置与所有类型元素写入本地缓存后可完整恢复', () => {
  const decoded = decodeDocument(encodeDocument({ label, elements }));
  expect(decoded?.label).toEqual(label);
  expect(decoded?.elements.map(withoutId)).toEqual(elements.map(withoutId));
  expect(new Set(decoded?.elements.map((el) => el.id)).size).toBe(elements.length);
});

it('缓存字段非法时逐项回退默认值并过滤无效元素，保留有效元素', () => {
  const raw = JSON.stringify({
    version: 2,
    label: { width: -5, height: 'bad', gap: 2, dpi: 0, copies: 3, direction: 1 },
    elements: [
      null,
      { type: 'text', x: 1, y: 2, font: '1', xMult: 1, yMult: 1, content: '保留' },
      { type: 'text', x: 'bad', y: 2, font: '1', xMult: 1, yMult: 1, content: '无效坐标' },
      { type: 'barcode', x: 0, y: 0, codeType: '128', height: 50, humanReadable: 1, narrow: 2, wide: 3 },
      { type: 'unknown', x: 0, y: 0 },
      { type: 'image', x: 0, y: 0, fileName: 'A.BMP', width: 10, height: 10, format: 'PNG' },
      { type: 'image', x: 0, y: 0, width: 8, height: 2, format: 'BITMAP', bitmapData: '0g11', bitmapMode: 9, bitmapSource: 'javascript:alert(1)' },
      { type: 'line', x: 5, y: 6, width: 30, height: 1, rotation: 'bad' },
      { type: 'qrcode', x: 1, y: 2, ecc: 'M', cellWidth: 4, content: 'x', model: 123, mask: 'S1' },
    ],
  });
  const decoded = decodeDocument(raw);
  expect(decoded?.label).toEqual({ ...DEFAULT_LABEL, gap: 2, copies: 3, direction: 1 });
  expect(decoded?.elements).toHaveLength(4);
  expect(decoded?.elements[0]).toMatchObject({ type: 'text', x: 1, y: 2, content: '保留' });
  // BITMAP 元素缺失文件名仍可恢复；非法十六进制被清理，未知模式回退 0
  expect(decoded?.elements[1]).toMatchObject({
    type: 'image', format: 'BITMAP', fileName: '', width: 8, height: 2, bitmapData: '011', bitmapMode: 0,
  });
  expect(decoded?.elements[1]).not.toHaveProperty('bitmapSource');
  expect(decoded?.elements[2]).toEqual(expect.objectContaining({ type: 'line', x: 5, y: 6, width: 30, height: 1 }));
  expect(decoded?.elements[2]).not.toHaveProperty('rotation');
  expect(decoded?.elements[3]).toMatchObject({ type: 'qrcode', mask: 'S1' });
  expect(decoded?.elements[3]).not.toHaveProperty('model');
});

it('旧版缓存中的 BITMAP 点阵按 0=黑点极性取反迁移', () => {
  const raw = JSON.stringify({
    version: 1,
    label,
    elements: [
      { type: 'image', x: 0, y: 0, width: 16, height: 2, format: 'BITMAP', bitmapData: '00FF00', bitmapMode: 0 },
    ],
  });
  const decoded = decodeDocument(raw);
  expect(decoded?.elements[0]).toMatchObject({ type: 'image', format: 'BITMAP', bitmapData: 'FF00FF' });
});

it('无缓存、JSON 损坏或缺少元素列表时返回 null', () => {
  expect(decodeDocument(null)).toBeNull();
  expect(decodeDocument('{broken')).toBeNull();
  expect(decodeDocument('[]')).toBeNull();
  expect(decodeDocument(JSON.stringify({ label: {}, elements: 'bad' }))).toBeNull();
});

it('可读写本地存储；存储被禁用或写入失败时安全降级', () => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  });
  try {
    expect(loadDocument()).toBeNull();
    const document = { label, elements: elements.slice(0, 1) };
    saveDocument(document);
    const loaded = loadDocument();
    expect(loaded?.label).toEqual(label);
    expect(loaded?.elements).toHaveLength(1);
    expect(loaded?.elements[0]).toMatchObject({ type: 'text', content: '名称 %order%' });

    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota exceeded'); },
    });
    expect(() => saveDocument(document)).not.toThrow();
    expect(loadDocument()).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
