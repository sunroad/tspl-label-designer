import { expect, it } from 'vitest';
import { mm2d } from './units';
import { DEFAULT_LABEL } from '../defaults';
import type { LabelElement } from '../types';
import { generateTSPL, getBox } from './tspl';
import { parseTSPL } from './parse';

const qr: Extract<LabelElement, { type: 'qrcode' }> = {
  id: 'qr-test', type: 'qrcode', x: 36, y: 295,
  ecc: 'H', cellWidth: 5, rotation: 0, content: 'MU2610220001',
};

it('二维码按真实模块数 × 模块宽度估算包围盒', () => {
  // Version 1 = 21 模块；cellWidth=5 → 105 点
  expect(getBox(qr)).toEqual({ w: 21 * 5, h: 21 * 5 });
  expect(generateTSPL(DEFAULT_LABEL, [qr])).toContain('QRCODE 36,295,H,5,A,0,"MU2610220001"');
});

it('二维码模块宽度为 1 点时边长等于模块数', () => {
  expect(getBox({ ...qr, cellWidth: 1 })).toEqual({ w: 21, h: 21 });
});

it('二维码内容换行导出为 TSPL 转义并可还原', () => {
  const multiline = { ...qr, content: '第一行\n第二行' };
  const code = generateTSPL(DEFAULT_LABEL, [multiline]);
  expect(code).toContain('QRCODE 36,295,H,5,A,0,"第一行\\[L]第二行"');
  expect(code.split('\n').filter((line) => line.startsWith('QRCODE'))).toHaveLength(1);
  expect(parseTSPL(code).elements).toEqual([
    expect.objectContaining({ type: 'qrcode', content: '第一行\n第二行' }),
  ]);
});

it('内置数字字体按 TSPL 固定字宽规格计算包围盒', () => {
  const text = (font: string, content: string): LabelElement => ({
    id: `t-${font}`, type: 'text', x: 0, y: 0, font, xMult: 1, yMult: 1, rotation: 0, content,
  });
  expect(getBox(text('1', 'AB'))).toEqual({ w: 16, h: 12 });
  expect(getBox(text('2', 'AB'))).toEqual({ w: 24, h: 20 });
  expect(getBox(text('3', 'AB'))).toEqual({ w: 32, h: 24 });
  expect(getBox(text('4', 'AB'))).toEqual({ w: 48, h: 32 });
  expect(getBox(text('5', 'AB'))).toEqual({ w: 64, h: 48 });
});

it('文本旋转 90/270 时按标签横纵应用放大倍数', () => {
  const text = (rotation: number, xMult: number, yMult: number): LabelElement => ({
    id: 't', type: 'text', x: 0, y: 0, font: '3', xMult, yMult, rotation, content: 'AB',
  });
  // 字体 3 = 16×24，2 字符宽 32、高 24
  expect(getBox(text(0, 2, 1))).toEqual({ w: 64, h: 24 });
  expect(getBox(text(90, 2, 1))).toEqual({ w: 32, h: 48 });
  expect(getBox(text(180, 2, 1))).toEqual({ w: 64, h: 24 });
  expect(getBox(text(270, 2, 1))).toEqual({ w: 32, h: 48 });
});

it('TSS/TST 16 与 24 点阵按全角 2 单元、半角 1 单元计算宽高', () => {
  const text = (font: string, content: string): LabelElement => ({
    id: `t-${font}`, type: 'text', x: 0, y: 0, font, xMult: 1, yMult: 1, rotation: 0, content,
  });
  expect(getBox(text('TSS16.BF2', 'A中'))).toEqual({ w: 8 + 16, h: 16 });
  expect(getBox(text('TST16.BF2', 'A中'))).toEqual({ w: 8 + 16, h: 16 });
  expect(getBox(text('TSS24.BF2', 'A中'))).toEqual({ w: 12 + 24, h: 24 });
  expect(getBox(text('TST24.BF2', 'A中'))).toEqual({ w: 12 + 24, h: 24 });
});

it('BITMAP 按宽字节数导出十六进制点阵，并可由导入还原', () => {
  const image: Extract<LabelElement, { type: 'image' }> = {
    id: 'img', type: 'image', x: 20, y: 20, fileName: '', width: 160, height: 80,
    format: 'BITMAP', rotation: 0, bitmapMode: 1,
    bitmapData: 'FF00',
  };
  expect(getBox(image)).toEqual({ w: 160, h: 80 });
  const code = generateTSPL(DEFAULT_LABEL, [image]);
  // 宽 160 点 = 20 字节；20 字节 × 80 行 = 1600 字节；不足补 00
  const line = code.split('\n').find((l) => l.startsWith('BITMAP '))!;
  expect(line.startsWith('BITMAP 20,20,20,80,1,FF00')).toBe(true);
  expect(line.slice('BITMAP 20,20,20,80,1,'.length)).toHaveLength(20 * 80 * 2);

  const parsed = parseTSPL(code);
  expect(parsed.errors.filter((e) => e.includes('BITMAP'))).toEqual([]);
  expect(parsed.elements).toEqual([
    expect.objectContaining({
      type: 'image', x: 20, y: 20, width: 160, height: 80,
      format: 'BITMAP', bitmapMode: 1,
      bitmapData: line.slice('BITMAP 20,20,20,80,1,'.length),
    }),
  ]);
});

it('BITMAP 宽度非 8 的倍数时向上对齐到整字节', () => {
  const image: Extract<LabelElement, { type: 'image' }> = {
    id: 'img', type: 'image', x: 0, y: 0, fileName: '', width: 20, height: 4,
    format: 'BITMAP', rotation: 0, bitmapData: 'AA',
  };
  expect(getBox(image)).toEqual({ w: 24, h: 4 });
  const code = generateTSPL(DEFAULT_LABEL, [image]);
  expect(code).toContain(`BITMAP 0,0,3,4,0,AA${'FF'.repeat(11)}`);
});

it('可读条码的包围盒包含下方文字，条纹高度仍按原值导出', () => {
  const barcode: Extract<LabelElement, { type: 'barcode' }> = {
    id: 'barcode-test', type: 'barcode', x: 10, y: 20, codeType: '128',
    height: 64, humanReadable: 1, rotation: 0, narrow: 2, wide: 3, content: '1234567890',
  };
  expect(getBox(barcode, 203).h).toBe(64 + mm2d(3, 203));
  expect(getBox({ ...barcode, humanReadable: 0 }, 203).h).toBe(64);
  expect(generateTSPL(DEFAULT_LABEL, [barcode])).toContain('BARCODE 10,20,"128",64,1,0,2,3,"1234567890"');
});
