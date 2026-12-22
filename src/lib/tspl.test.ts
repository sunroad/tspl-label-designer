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

it('可读条码的包围盒包含下方文字，条纹高度仍按原值导出', () => {
  const barcode: Extract<LabelElement, { type: 'barcode' }> = {
    id: 'barcode-test', type: 'barcode', x: 10, y: 20, codeType: '128',
    height: 64, humanReadable: 1, rotation: 0, narrow: 2, wide: 3, content: '1234567890',
  };
  expect(getBox(barcode, 203).h).toBe(64 + mm2d(3, 203));
  expect(getBox({ ...barcode, humanReadable: 0 }, 203).h).toBe(64);
  expect(generateTSPL(DEFAULT_LABEL, [barcode])).toContain('BARCODE 10,20,"128",64,1,0,2,3,"1234567890"');
});
