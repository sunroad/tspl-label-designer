import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import VariablePanel from './VariablePanel';

it('变量表保留预览值换行，编辑弹窗使用多行输入框', () => {
  const html = renderToStaticMarkup(
    <VariablePanel variables={[{ token: '%addr%', preview: '第一行\n第二行' }]} open onToggle={() => {}} onChange={() => {}} />,
  );
  expect(html).toContain('<td class="variable-preview">第一行\n第二行</td>');
  expect(html).toContain('<textarea id="variable-preview"');
  expect(html).not.toContain('<input id="variable-preview"');
});
