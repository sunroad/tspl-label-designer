import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import type { QrElement, TextElement } from '../types';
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
