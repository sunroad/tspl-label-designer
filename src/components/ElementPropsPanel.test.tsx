import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { ImageElement, QrElement, TextElement } from '../types';
import ElementPropsPanel from './ElementPropsPanel';

it('为导入且未保存的字体显示当前选项', () => {
  const el: TextElement = {
    id: 't', type: 'text', x: 0, y: 0, font: 'MYFONT',
    rotation: 0, xMult: 1, yMult: 1, content: 'ABC',
  };
  const html = renderToStaticMarkup(
    <ElementPropsPanel el={el} open onToggle={() => {}} onChange={() => {}}
      onDuplicate={() => {}} onDelete={() => {}} />,
  );

  expect(html).toContain('MYFONT (导入)');
  expect(html).toContain('aria-haspopup="listbox"');
});

it('图像 BITMAP 格式提供字节宽度、模式与点阵数据编辑，并显示字节数', () => {
  const el: ImageElement = {
    id: 'img', type: 'image', x: 0, y: 0, fileName: '', width: 160, height: 80,
    format: 'BITMAP', rotation: 0, bitmapMode: 1, bitmapData: 'FF00',
    bitmapSource: 'data:image/png;base64,AAA',
  };
  const html = renderToStaticMarkup(
    <ElementPropsPanel el={el} open onToggle={() => {}} onChange={() => {}}
      onDuplicate={() => {}} onDelete={() => {}} />,
  );

  expect(html).toContain('BITMAP · 随标签发送原始点阵');
  expect(html).toContain('宽 (字节，1 字节 = 8 点)');
  expect(html).toContain('高 (点)');
  expect(html).toContain('1 · 叠加 (OR)');
  expect(html).toContain('点阵数据（十六进制）');
  expect(html).toContain('0=黑点、1=白点');
  expect(html).toContain('20 字节（160 点）× 80 行 = 1600 字节');
  expect(html).toContain('当前 2 字节');
  expect(html).toContain('重新生成');
  expect(html).toContain('已保留原图副本');
  expect(html).not.toContain('文件名');
});

it('二维码内容使用可换行的多行输入框', () => {
  const el: QrElement = {
    id: 'q', type: 'qrcode', x: 0, y: 0, ecc: 'M', cellWidth: 4,
    rotation: 0, content: '第一行\n第二行',
  };
  const html = renderToStaticMarkup(
    <ElementPropsPanel el={el} open onToggle={() => {}} onChange={() => {}}
      onDuplicate={() => {}} onDelete={() => {}} />,
  );

  expect(html).toContain('<textarea');
  expect(html).not.toContain('<input aria-label="内容"');
});
