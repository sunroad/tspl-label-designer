import { expect, it } from 'vitest';
import {
  bitmapSvgPath,
  bitmapWidthBytes,
  fitBitmapSize,
  hexToBitmapBytes,
  invertBitmapHex,
  normalizeBitmapHex,
  parseBitmapHexStrict,
  resizeBitmapHeight,
  resizeBitmapWidth,
  rgbaToBitmapHex,
  sanitizeBitmapHex,
} from './bitmap';

it('宽度按字节向上取整，点阵数据按宽度×高度补白（FF）或截断', () => {
  expect(bitmapWidthBytes(160)).toBe(20);
  expect(bitmapWidthBytes(161)).toBe(21);
  expect(bitmapWidthBytes(0)).toBe(1);
  expect(normalizeBitmapHex('00', 2, 2)).toBe(`00${'FF'.repeat(3)}`);
  expect(normalizeBitmapHex('0102030405', 2, 2)).toBe('01020304');
  expect(normalizeBitmapHex('zz11 22', 1, 2)).toBe('1122');
  expect(hexToBitmapBytes('0a0B')).toEqual(new Uint8Array([0x0a, 0x0b]));
  expect(invertBitmapHex('00FF0A')).toBe('FF00F5');
});

it('严格解析十六进制：允许空白，拒绝空串、奇数位和非法字符', () => {
  expect(parseBitmapHexStrict(' 0a FF ')).toEqual(new Uint8Array([0x0a, 0xff]));
  expect(parseBitmapHexStrict('')).toBeNull();
  expect(parseBitmapHexStrict('abc')).toBeNull();
  expect(parseBitmapHexStrict('0g')).toBeNull();
  expect(sanitizeBitmapHex('ab cd-ef')).toBe('ABCDEF');
});

it('RGBA 转点阵：MSB 在左、0=黑点、透明按白点、逐行按字节对齐', () => {
  // 2 字节宽（16 点）× 2 行：第 1 行第 1 点与第 9 点为黑，第 2 行最后一点为黑
  const rgba = new Uint8Array(16 * 2 * 4).fill(255);
  const setPixel = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    const i = (y * 16 + x) * 4;
    rgba[i] = r; rgba[i + 1] = g; rgba[i + 2] = b; rgba[i + 3] = a;
  };
  setPixel(0, 0, 0, 0, 0);       // 第 1 字节 MSB
  setPixel(8, 0, 0, 0, 0);       // 第 2 字节 MSB
  setPixel(15, 1, 0, 0, 0);      // 第 2 行第 2 字节 LSB
  setPixel(2, 1, 0, 0, 0, 0);    // 透明像素不算黑点
  expect(rgbaToBitmapHex(rgba, 2, 2)).toBe('7F7FFFFE');
});

it('预览路径按行合并连续黑点（位 0 = 黑）', () => {
  // 2 字节宽 × 2 行：第 1 行最左 3 点为黑（0x1F），第 2 行最右 1 点为黑（0xFE）
  expect(bitmapSvgPath('1FFFFFFE', 2, 2)).toBe('M0 0h3v1h-3zM15 1h1v1h-1z');
  expect(bitmapSvgPath('', 2, 2)).toBe('');
});

it('修改宽度（字节）或高度（点）时按当前比例计算新尺寸，宽度保持 8 点对齐', () => {
  // 当前 160×80 点（20 字节 × 80 行）
  expect(resizeBitmapWidth(40, 160, 80)).toEqual({ width: 320, height: 160 });
  expect(resizeBitmapWidth(10, 160, 80)).toEqual({ width: 80, height: 40 });
  expect(resizeBitmapWidth(1, 160, 80)).toEqual({ width: 8, height: 4 });
  expect(resizeBitmapHeight(160, 160, 80)).toEqual({ width: 320, height: 160 });
  expect(resizeBitmapHeight(20, 160, 80)).toEqual({ width: 40, height: 20 });
  expect(resizeBitmapHeight(5, 160, 80)).toEqual({ width: 8, height: 5 });
});

it('图片等比适配到目标框，宽度按 8 点对齐', () => {
  expect(fitBitmapSize(400, 200, 160, 160)).toEqual({ widthBytes: 20, width: 160, height: 80 });
  expect(fitBitmapSize(100, 100, 160, 160)).toEqual({ widthBytes: 20, width: 160, height: 160 });
  expect(fitBitmapSize(1000, 10, 160, 160)).toEqual({ widthBytes: 20, width: 160, height: 2 });
  expect(fitBitmapSize(1, 1, 12, 5)).toEqual({ widthBytes: 1, width: 8, height: 5 });
});
