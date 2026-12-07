import { expect, it } from 'vitest';
import type { LabelElement } from '../types';
import { DEFAULT_LABEL, DEFAULT_ELEMENTS } from '../defaults';
import { generateZPL, importZPL } from './zpl';
import { parseTSPL } from './parse';
import { getBox } from './tspl';

it('将演示标签转换为有纸张尺寸、文字、条码、二维码和打印份数的 ZPL II', () => {
  const { code, warnings } = generateZPL(DEFAULT_LABEL, DEFAULT_ELEMENTS);
  expect(code).toMatch(/^\^XA\n\^CI28\n\^PW480\n\^LL320\n/);
  expect(code).toContain('^FO32,32^A@N,24,12,TSS24.BF2^FH^FD');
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
  expect(code).toContain('^FO-22,3^A3R,24,48^FH^FD_41_5E_7E_5F_E4_B8_AD_E6_96_87^FS');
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

it('导入 ZPL 保留旋转、字体名，并把绝对字号反推为倍增', () => {
  const zpl = [
    '^XA', '^CI28', '^PW480', '^LL320',
    '^FO32,32^A@N,24,12,TSS24.BF2^FH^FD_E4_BA_A7_E5_93_81^FS',
    '^FO40,80^A0R,72,48^FDROTATE^FS',
    '^FO0,0^A0N,24,12^FDSIZE^FS',
    '^FO50,100^A3B,48,24^FD270^FS',
    '^PQ1', '^XZ',
  ].join('\n');
  const { text, warnings } = importZPL(zpl, 203);
  expect(text).toContain('TEXT 32,32,"TSS24.BF2",0,1,1,"产品"');
  expect(text).toMatch(/TEXT 112,80,"0",90,6,9,"ROTATE"/);
  expect(text).toContain('TEXT 50,172,"3",270,1,2,"270"');
  const parsed = parseTSPL(text, 203);
  expect(parsed.elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'text', font: 'TSS24.BF2', rotation: 0, xMult: 1, yMult: 1, content: '产品' }),
    expect.objectContaining({ type: 'text', font: '0', rotation: 90, xMult: 6, yMult: 9, content: 'ROTATE', x: 112, y: 80 }),
    expect.objectContaining({ type: 'text', font: 'TSS24.BF2', rotation: 0, xMult: 1, yMult: 1, content: 'SIZE' }),
    expect.objectContaining({ type: 'text', font: '3', rotation: 270, xMult: 1, yMult: 2, content: '270', x: 50, y: 172 }),
  ]));
  expect(warnings.some((w) => w.includes('^A0') && w.includes('TSS24.BF2'))).toBe(true);
});

it('自研导出再导入时字体与旋转可 round-trip', () => {
  const source: LabelElement[] = [
    { id: 'a', type: 'text', x: 10, y: 20, font: 'TSS24.BF2', xMult: 2, yMult: 3, rotation: 90, content: 'AB' },
    { id: 'b', type: 'text', x: 30, y: 40, font: '3', xMult: 1, yMult: 1, rotation: 180, content: 'Hi' },
  ];
  const { code } = generateZPL(DEFAULT_LABEL, source);
  expect(code).toContain('^A@R,72,24,TSS24.BF2');
  expect(code).toContain('^A3I,24,24');
  const { text } = importZPL(code, 203);
  const { elements } = parseTSPL(text, 203);
  expect(elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ font: 'TSS24.BF2', rotation: 90, xMult: 2, yMult: 3, content: 'AB', x: 10, y: 20 }),
    expect.objectContaining({ font: '3', rotation: 180, xMult: 1, yMult: 1, content: 'Hi', x: 30, y: 40 }),
  ]));
});

it('^FWR + ^CW + ^A1,h,w 保留旋转/字体/坐标；二维码坐标保持 FO', () => {
  const code = [
    '^XA', '^FWR', '^CW1,A:SCN.TTF', '^CI28',
    '^PW1260', '^LL2160',
    '^FO30,48^GB1200,2110,5,B,0^FS',
    '^A1,60,60^FO1138,64^FD产品名称^FS',
    '^A1,55,55^FO1015,320^FD%POModel%^FS',
    '^FO310,64^BQ,2,10,4^FDMM,A%UnitSN%^FS',
    '^XZ',
  ].join('\n');
  const { text } = importZPL(code, 203);
  expect(text).toContain('TEXT 1198,64,"SCN.TTF",90,2.502,2.502,"产品名称"');
  expect(text).toContain('TEXT 1070,320,"SCN.TTF",90,2.294,2.294,"%POModel%"');
  expect(text).toContain('QRCODE 310,64,M,10,A,0,"%UnitSN%"');
  const { elements } = parseTSPL(text, 203);
  expect(elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'text', x: 1198, y: 64, font: 'SCN.TTF', rotation: 90, xMult: 2.502, yMult: 2.502, content: '产品名称' }),
    expect.objectContaining({ type: 'text', x: 1070, y: 320, font: 'SCN.TTF', rotation: 90, xMult: 2.294, yMult: 2.294, content: '%POModel%' }),
    expect.objectContaining({ type: 'qrcode', x: 310, y: 64, cellWidth: 10, rotation: 0, ecc: 'M', content: '%UnitSN%' }),
  ]));
});

it('二维码预览边长按模块数×放大，坐标仍为 FO', () => {
  const { text } = importZPL([
    '^XA', '^FWR', '^PW1260', '^LL2160',
    '^FO310,64^BQ,2,10,4^FDMM,A%UnitSN%^FS',
    '^A0,55,55^FO265,320^FD本产品经检验合格，允许出厂^FS',
    '^XZ',
  ].join('\n'), 203);
  const { elements } = parseTSPL(text, 203);
  const qr = elements.find((el) => el.type === 'qrcode')!;
  const cert = elements.find((el) => el.type === 'text' && el.content.includes('检验合格'))!;
  expect(qr).toEqual(expect.objectContaining({ x: 310, y: 64, cellWidth: 10, rotation: 0, content: '%UnitSN%' }));
  const box = getBox(qr, 203);
  expect(box).toEqual({ w: 210, h: 210 });
  // 旧估算 261 点会盖住 y=320 的检验文字；真实 Version1×10=210 点止于 274。
  expect(qr.y + box.h).toBeLessThan(cert.y);
});

it('^FH_ 中的原样 UTF-8 中文与十六进制字节混用时仍能正确导入', () => {
  const code = [
    '^XA', '^FWR', '^CW1,A:SCN.TTF', '^CI28', '^PW1260', '^LL2160',
    '^A1,70,70^FO660,1110^FH_^FD颜色：^FS',
    '^A1,70,70^FO1097,64^FH_^FD产品编码: %POPartNumber%^FS',
    '^A1,70,70^FO61,64^FH_^FD客户: %CustomerName%^FS',
    '^A1,70,70^FO660,1610^FH_^FD数量(kg):^FS',
    '^A1,70,70^FO660,1360^FH_^FD_E9_A2_9C色：%Color%^FS',
    '^A1,55,55^FO1138,64^FD产品名称^FS',
    '^XZ',
  ].join('\n');
  const { text } = importZPL(code, 203);
  const contents = parseTSPL(text, 203).elements.filter((el) => el.type === 'text').map((el) => el.content);
  expect(contents).toEqual(['颜色：', '产品编码: %POPartNumber%', '客户: %CustomerName%', '数量(kg):', '颜色：%Color%', '产品名称']);
});

it('^FH 转义符按字段生效，且支持自定义转义符', () => {
  const code = [
    '^XA', '^CI28',
    '^FO0,0^A0N,24,24^FH#^FD中文#EF#BC#9A^FS',
    '^FO0,40^A0N,24,24^FD_41 中文^FS',
    '^XZ',
  ].join('\n');
  const { text } = importZPL(code);
  const contents = parseTSPL(text).elements.filter((el) => el.type === 'text').map((el) => el.content);
  expect(contents).toEqual(['中文：', '_41 中文']);
});
