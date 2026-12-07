import { expect, it } from 'vitest';
import { detectImportFormat } from './importFormat';
import { parseTSPL } from './parse';
import { importZPL } from './zpl';

it('从内容识别扩展名无关的 ZPL 和 TSPL，并使用对应解析器导入', () => {
  const zpl = '\uFEFF^XA^PW300^LL600^FO20,30^FDHello^FS^XZ';
  const tspl = 'SIZE 50 mm,30 mm\r\nTEXT 10,20,"3",0,1,1,"Hello"\r\nPRINT 1';
  expect(detectImportFormat(zpl)).toBe('zpl');
  expect(detectImportFormat(tspl)).toBe('tsc');
  expect(parseTSPL(importZPL(zpl, 300).text, 300).label).toMatchObject({ width: 25.4, height: 50.8, dpi: 300 });
  expect(parseTSPL(tspl, 203).elements).toEqual([expect.objectContaining({ type: 'text', x: 10, y: 20, content: 'Hello' })]);
});

it('ZPL 字段内的 TSPL 文字不会误判，混合或未知内容不会导入', () => {
  expect(detectImportFormat('^XA^FO0,0^FD SIZE 50 mm,30 mm^FS^XZ')).toBe('zpl');
  expect(detectImportFormat('SIZE 50 mm,30 mm\n^XA^XZ')).toBeNull();
  expect(detectImportFormat('some random text')).toBeNull();
  expect(detectImportFormat('')).toBeNull();
});
