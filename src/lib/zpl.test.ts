import { expect, it } from 'vitest';
import type { LabelElement } from '../types';
import { DEFAULT_LABEL, DEFAULT_ELEMENTS } from '../defaults';
import { generateZPL } from './zpl';

it('将演示标签转换为有纸张尺寸、文字、条码、二维码和打印份数的 ZPL II', () => {
  const { code, warnings } = generateZPL(DEFAULT_LABEL, DEFAULT_ELEMENTS);
  expect(code).toMatch(/^\^XA\n\^CI28\n\^PW480\n\^LL320\n/);
  expect(code).toContain('^FO32,32^A0N,24,12^FH^FD');
  expect(code).toContain('^BCN,72,Y,N^FH^FD');
  expect(code).toContain('^BQN,2,4^FH^FD_4C_41_2C');
  expect(code).toContain('^GB160,3,3^FS');
  expect(code).toMatch(/\^PQ1\n\^XZ$/);
  expect(warnings).toEqual(expect.arrayContaining([expect.stringContaining('非 ASCII'), expect.stringContaining('介质校准')]));
});

it('偏移、DPI、旋转、份数和指令字符均按 ZPL 字段语义输出', () => {
  const text: LabelElement = { id: 't', type: 'text', x: 1.6, y: 3.4, font: '3', xMult: 2, yMult: 1, rotation: 90, content: 'A^~_中文' };
  const { code } = generateZPL({ ...DEFAULT_LABEL, width: 25.4, height: 50.8, dpi: 300, printOffsetX: 4, printOffsetY: -2, copies: 3, gap: 0 }, [text]);
  expect(code).toContain('^PW300\n^LL600\n^LS4\n^LT-2');
  expect(code).toContain('^FO2,3^A0R,24,48^FH^FD_41_5E_7E_5F_E4_B8_AD_E6_96_87^FS');
  expect(code).toContain('^PQ3\n^XZ');
});

it('无法可靠转换的类型给出明确提示，不生成误导性的打印字段', () => {
  const elements: LabelElement[] = [
    { id: 'image', type: 'image', x: 10, y: 20, width: 50, height: 30, format: 'BMP', fileName: 'LOGO.BMP' },
    { id: 'ean', type: 'barcode', x: 5, y: 6, codeType: 'EAN128', height: 30, humanReadable: 0, narrow: 2, wide: 3, content: '123' },
    { id: 'arc', type: 'arc', x: 0, y: 0, width: 10, height: 10, thickness: 1, startAngle: 0, sweepAngle: 180 },
  ];
  const { code, warnings } = generateZPL(DEFAULT_LABEL, elements);
  expect(code).not.toContain('LOGO.BMP');
  expect(code).not.toContain('^BY');
  expect(warnings).toEqual(expect.arrayContaining([
    expect.stringContaining('图片只保存了打印机中的文件名'),
    expect.stringContaining('EAN128'),
    expect.stringContaining('arc'),
  ]));
});
