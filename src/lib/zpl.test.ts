import { expect, it } from 'vitest';
import type { LabelElement } from '../types';
import { DEFAULT_LABEL, DEFAULT_ELEMENTS } from '../defaults';
import { generateZPL, importZPL } from './zpl';
import { parseTSPL } from './parse';
import { generateTSPL, getBox } from './tspl';
import { mm2d } from './units';

it('将演示标签转换为有纸张尺寸、文字、条码、二维码和打印份数的 ZPL II', () => {
  const { code, warnings } = generateZPL(DEFAULT_LABEL, DEFAULT_ELEMENTS);
  expect(code).toMatch(/^\^XA\n\^FWN\n\^CI28\n\^PW480\n\^LL320\n/);
  expect(code).toContain('^A@,24,12,TSS24.BF2^FO32,32^FD产品名称^FS');
  expect(code).not.toContain('_E4_BA_A7');
  expect(code).toContain('^BC,72,Y,N^FD6901234567890^FS');
  expect(code).toContain('^BQ,2,4^FDMM,Ahttps://example.com^FS');
  expect(code).toContain('^GB160,3,3,B,0^FS');
  expect(code).toMatch(/\^PQ1\n\^XZ$/);
  expect(warnings).toEqual(expect.arrayContaining([expect.stringContaining('非 ASCII'), expect.stringContaining('介质校准')]));
});

it('偏移、DPI、旋转、份数和指令字符均按 ZPL 字段语义输出', () => {
  const text: LabelElement = { id: 't', type: 'text', x: 1.6, y: 3.4, font: '3', xMult: 2, yMult: 1, rotation: 90, content: 'A^~_中文' };
  const { code } = generateZPL({ ...DEFAULT_LABEL, width: 25.4, height: 50.8, dpi: 300, printOffsetX: 4, printOffsetY: -2, copies: 3, gap: 0 }, [text]);
  expect(code).toContain('^PW300\n^LL600\n^LS4\n^LT-2');
  expect(code).toContain('^FWR');
  expect(code).toContain('^A3,48,16^FO-46,3^FH_^FDA_5E_7E_5F中文^FS');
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
  expect(text).toMatch(/TEXT 112,80,"1",90,6,6,"ROTATE"/);
  expect(text).toContain('TEXT 50,172,"3",270,2,2,"270"');
  const parsed = parseTSPL(text, 203);
  expect(parsed.label).toMatchObject({ width: 60.1, height: 40, dpi: 203 });
  expect(parsed.elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'text', font: 'TSS24.BF2', rotation: 0, xMult: 1, yMult: 1, content: '产品' }),
    expect.objectContaining({ type: 'text', font: '1', rotation: 90, xMult: 6, yMult: 6, content: 'ROTATE', x: 112, y: 80 }),
    expect.objectContaining({ type: 'text', font: 'TSS24.BF2', rotation: 0, xMult: 1, yMult: 1, content: 'SIZE' }),
    expect.objectContaining({ type: 'text', font: '3', rotation: 270, xMult: 2, yMult: 2, content: '270', x: 50, y: 172 }),
  ]));
  expect(warnings.some((w) => w.includes('^A0') && w.includes('TSS24.BF2'))).toBe(true);
});

it('二维码内容换行在 ZPL 导出导入和 TSPL 往返中保留', () => {
  const qr: LabelElement = {
    id: 'q', type: 'qrcode', x: 10, y: 10, ecc: 'M', cellWidth: 4,
    rotation: 0, content: '第一行\n第二行',
  };
  const { code } = generateZPL(DEFAULT_LABEL, [qr]);
  expect(code).toContain('^FH_^FDMM,A第一行_0A第二行^FS');
  const { text } = importZPL(code, 203);
  expect(text).toContain('QRCODE 10,10,M,4,A,0,M2,S7,"第一行\\[L]第二行"');
  expect(parseTSPL(text).elements).toEqual([
    expect.objectContaining({ type: 'qrcode', content: '第一行\n第二行' }),
  ]);
});

it('自研导出再导入时字体与旋转可 round-trip', () => {
  const source: LabelElement[] = [
    { id: 'a', type: 'text', x: 10, y: 20, font: 'TSS24.BF2', xMult: 2, yMult: 3, rotation: 90, content: 'AB' },
    { id: 'b', type: 'text', x: 30, y: 40, font: '3', xMult: 1, yMult: 1, rotation: 180, content: 'Hi' },
  ];
  const { code } = generateZPL(DEFAULT_LABEL, source);
  expect(code).not.toMatch(/\^FW[NRIB]/);
  expect(code).toContain('^A@R,48,36,TSS24.BF2');
  expect(code).toContain('^A3I,24,16');
  const { text } = importZPL(code, 203);
  const { elements } = parseTSPL(text, 203);
  expect(elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ font: 'TSS24.BF2', rotation: 90, xMult: 2, yMult: 3, content: 'AB', x: 10, y: 20 }),
    expect.objectContaining({ font: '3', rotation: 180, xMult: 1, yMult: 1, content: 'Hi', x: 30, y: 40 }),
  ]));
});

it('自定义 TTF 经 ^CW 映射为 ^An，同向时配合 ^FW', () => {
  const elements: LabelElement[] = [
    {
      id: 't', type: 'text', x: 100, y: 64, font: 'SCN.TTF',
      xMult: 2.5, yMult: 2.5, rotation: 90, content: '产品编码: %POPartNumber%',
    },
  ];
  const { code } = generateZPL(DEFAULT_LABEL, elements);
  expect(code).toMatch(/^\^XA\n\^FWR\n\^CW1,E:SCN\.TTF\n\^CI28\n/);
  expect(code).toMatch(/\^A1,\d+,\d+\^FO/);
  expect(code).toContain('^FD产品编码: %POPartNumber%^FS');
  expect(code).not.toContain('^A@');
});

it('旋转不一致时不写页级 ^FW，字段自带方向', () => {
  const elements: LabelElement[] = [
    { id: 'a', type: 'text', x: 10, y: 20, font: '3', xMult: 1, yMult: 1, rotation: 0, content: 'A' },
    { id: 'b', type: 'text', x: 30, y: 40, font: '3', xMult: 1, yMult: 1, rotation: 90, content: 'B' },
  ];
  const { code } = generateZPL(DEFAULT_LABEL, elements);
  expect(code).not.toMatch(/\^FW[NRIB]/);
  expect(code).toContain('^A3N,');
  expect(code).toContain('^A3R,');
});

it('90° 二维码导出 FO 为旋转后包围盒左上角，再导入坐标不丢', () => {
  const qr: LabelElement = {
    id: 'q', type: 'qrcode', x: 355, y: 110, cellWidth: 10, rotation: 90, ecc: 'M', content: '%PONumber%',
  };
  const { code } = generateZPL({ ...DEFAULT_LABEL, width: 158, height: 270, gap: 0 }, [qr]);
  expect(code).toContain('^FWR');
  expect(code).toContain('^FO105,110^BQ,2,10^FDMM,A%PONumber%^FS');
  const { text } = importZPL(code, 203);
  expect(text).toContain('QRCODE 355,110,M,10,A,90,M2,S7,"%PONumber%"');
  const { elements } = parseTSPL(text, 203);
  expect(elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'qrcode', x: 355, y: 110, cellWidth: 10, rotation: 90, content: '%PONumber%' }),
  ]));
});

it('^FWR + ^CW + ^A1,h,w 保留旋转/字体/坐标；二维码按旋转后支点补偿实际边长', () => {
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
  expect(text).toContain('QRCODE 560,64,M,10,A,90,M2,S7,"%UnitSN%"');
  const { elements } = parseTSPL(text, 203);
  expect(elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'text', x: 1198, y: 64, font: 'SCN.TTF', rotation: 90, xMult: 2.502, yMult: 2.502, content: '产品名称' }),
    expect.objectContaining({ type: 'text', x: 1070, y: 320, font: 'SCN.TTF', rotation: 90, xMult: 2.294, yMult: 2.294, content: '%POModel%' }),
    expect.objectContaining({ type: 'qrcode', x: 560, y: 64, cellWidth: 10, rotation: 90, ecc: 'M', content: '%UnitSN%' }),
  ]));
});

it('二维码按模块数×放大补偿旋转，旋转后包围盒仍与目标 TSPL 一致', () => {
  const { text } = importZPL([
    '^XA', '^FWR', '^PW1260', '^LL2160',
    '^FO310,64^BQ,2,10,4^FDMM,A%UnitSN%^FS',
    '^A0,55,55^FO265,320^FD本产品经检验合格，允许出厂^FS',
    '^XZ',
  ].join('\n'), 203);
  const { elements } = parseTSPL(text, 203);
  const qr = elements.find((el) => el.type === 'qrcode')!;
  const cert = elements.find((el) => el.type === 'text' && el.content.includes('检验合格'))!;
  expect(qr).toEqual(expect.objectContaining({ x: 560, y: 64, cellWidth: 10, rotation: 90, content: '%UnitSN%' }));
  const box = getBox(qr, 203);
  expect(box).toEqual({ w: 250, h: 250 });
  expect(qr.x - box.w).toBe(310);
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

it('^FWR 示例按 Version 2×10 生成坐标 605,110；^FWN 不补偿', () => {
  const code = [
    '^XA', '^CI28', '^PW1260', '^LL2160', '^FWR',
    '^FO355,110^BQ,2,10,5^FDMM,A%PONumber%^FS',
    '^FWN', '^FO355,400^BQ,2,10,5^FDMM,A%PONumber%^FS',
    '^XZ',
  ].join('\n');
  const { text, warnings } = importZPL(code);
  expect(text).toContain('QRCODE 605,110,M,10,A,90,M2,S7,"%PONumber%"');
  expect(text).toContain('QRCODE 355,400,M,10,A,0,M2,S7,"%PONumber%"');
  expect(warnings.some((item) => item.includes('动态变量'))).toBe(true);
  const qr = parseTSPL(text).elements.filter((el) => el.type === 'qrcode');
  expect(qr.map((el) => ({ x: el.x, y: el.y, rotation: el.rotation }))).toEqual([
    { x: 605, y: 110, rotation: 90 }, { x: 355, y: 400, rotation: 0 },
  ]);
  expect(getBox(qr[0])).toEqual({ w: 250, h: 250 });
  expect(generateTSPL(DEFAULT_LABEL, qr)).toContain('QRCODE 605,110,M,10,A,90,M2,S7,"%PONumber%"');
});

it('二维码固定内容按纠错等级自动选 Version 1 / 2 后补偿', () => {
  const code = [
    '^XA', '^FWR',
    '^FO355,110^BQ,2,10^FDMM,A1234567890^FS',
    '^FO355,400^BQ,2,10^FDMM,Aabcdefghijklmnop^FS',
    '^FO355,700^BQ,2,10^FDHH,Aabcdefghij^FS',
    '^XZ',
  ].join('\n');
  const { text } = importZPL(code);
  expect(text).toContain('QRCODE 565,110,M,10,A,90,M2,S7,"1234567890"');
  expect(text).toContain('QRCODE 605,400,M,10,A,90,M2,S7,"abcdefghijklmnop"');
  expect(text).toContain('QRCODE 605,700,H,10,A,90,M2,S7,"abcdefghij"');
});

it('按确认的纸张尺寸缩放坐标与二维码模块宽度', () => {
  const code = [
    '^XA', '^PW1260', '^LL2160', '^LS30', '^LT48', '^FWR',
    '^FO355,110^BQ,2,10,5^FDMM,A%PONumber%^FS',
    '^FO30,48^GB600,4,4,B,0^FS',
    '^XZ',
  ].join('\n');
  const { text } = importZPL(code, 203, { width: 106.68, height: 182.88 });
  expect(text).toContain('SIZE 106.7 mm,182.9 mm');
  expect(text).toContain('REFERENCE 20,32');
  expect(text).toContain('QRCODE 415,74,M,7,A,90,M2,S7,"%PONumber%"');
  expect(text).toContain('BAR 20,32,406,3');
  const qr = parseTSPL(text, 203).elements.find((el) => el.type === 'qrcode')!;
  expect(getBox(qr, 203)).toEqual({ w: 175, h: 175 });
  expect(qr.x - getBox(qr, 203).w).toBe(Math.round(355 * 203 / 300));
});

it('导入时以实测宽高与打印头 DPI 换算纸张及元素点数', () => {
  const code = '^XA^PW1200^LL1800^FO600,900^GB300,150,3^FS^XZ';
  const { text } = importZPL(code, 203, { width: 101.6, height: 152.4 });
  const { label, elements } = parseTSPL(text, 203);
  expect(label).toMatchObject({ width: 101.6, height: 152.4, dpi: 203 });
  expect(mm2d(label.width, label.dpi)).toBe(812);
  expect(mm2d(label.height, label.dpi)).toBe(1218);
  expect(elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'box', x: 406, y: 609, width: 203, height: 102 }),
  ]));
});

it('打印头为 300 DPI 时，实测 105 × 180 mm 的 ZPL 内容填充纸张', () => {
  const code = [
    '^XA', '^FWR', '^CW1,E:SCN.TTF', '^CI28', '^PW839', '^LL1439',
    '^FO20,32^GB799,1405,3,B,0^FS',
    '^A1,47,47^FO730,43^FD产品编码: %POPartNumber%^FS',
    '^FO236,73^BQ,2,7^FDMM,A%PONumber%^FS', '^PQ1', '^XZ',
  ].join('\n');
  const { text } = importZPL(code, 300, { width: 105, height: 180 });
  const { label, elements } = parseTSPL(text, 300);
  const border = elements.find((el) => el.type === 'box')!;
  const qr = elements.find((el) => el.type === 'qrcode')!;
  expect(label).toMatchObject({ width: 105, height: 180, dpi: 300 });
  expect(mm2d(label.width, label.dpi)).toBe(1240);
  expect(mm2d(label.height, label.dpi)).toBe(2126);
  expect(border.x + border.width).toBeGreaterThan(1200);
  expect(border.y + border.height).toBeGreaterThan(2100);
  expect(border.x + border.width).toBeLessThan(1240);
  expect(border.y + border.height).toBeLessThan(2126);
  expect(qr).toEqual(expect.objectContaining({ type: 'qrcode', cellWidth: 10, rotation: 90 }));
  expect(elements).toEqual(expect.arrayContaining([
    expect.objectContaining({ type: 'text', font: 'SCN.TTF', rotation: 90, content: '产品编码: %POPartNumber%' }),
  ]));
});
