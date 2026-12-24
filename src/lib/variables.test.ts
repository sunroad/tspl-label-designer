import { expect, it } from 'vitest';
import { DEFAULT_LABEL } from '../defaults';
import type { LabelElement } from '../types';
import { generateTSPL, getBox } from './tspl';
import { appendMissingVariables, diffVariables, formatVariablesText, parseVariablesText, previewElement, renameTokens, resolvePreview, VARIABLE_TOKEN } from './variables';
import { parseTSPL } from './parse';

it('变量仅改变预览内容和文字宽度，TSPL 导出保留占位符', () => {
  const text: LabelElement = { id: 'text', type: 'text', x: 0, y: 0, font: '1', rotation: 0, xMult: 1, yMult: 1, content: '单号：%order%' };
  const variables = [{ token: '%order%', preview: '1234567890' }];
  const shown = previewElement(text, variables);
  expect(shown).toMatchObject({ content: '单号：1234567890' });
  expect(getBox(shown).w).toBeGreaterThan(getBox(text).w);
  expect(generateTSPL(DEFAULT_LABEL, [text])).toContain('"单号：%order%"');
});

it('重复变量一次替换，未知变量和替换值中的占位符保持原样', () => {
  expect(resolvePreview('%a% / %a% / %unknown%', [{ token: '%a%', preview: '%other%' }]))
    .toBe('%other% / %other% / %unknown%');
});

it('自定义包围符号与旧格式同时预览，较长占位符优先且预览值不递归替换', () => {
  const variables = [
    { token: '%order%', preview: '旧格式' },
    { token: '##order##', preview: '新格式' },
    { token: '#%order#%', preview: '%order%' },
    { token: '#order#', preview: '短格式' },
    { token: '{{order}}', preview: '双花括号' },
  ];
  expect(resolvePreview('%order% / ##order## / #%order#% / #order# / {{order}} / ##missing## / {{missing}}', variables))
    .toBe('旧格式 / 新格式 / %order% / 短格式 / 双花括号 / ##missing## / {{missing}}');
});

it('变量格式要求两侧包围符号一致且名称合法', () => {
  for (const token of ['%name%', '##name##', '#%name#%', '$order_2$', '.name.', '{{name}}', '{{order_2}}']) {
    expect(VARIABLE_TOKEN.test(token)).toBe(true);
  }
  for (const token of ['%name#', '##name#', '%2name%', 'name', '%%', 'a name', '{{2name}}', '{{name}', '{name}', '{{{name}}}', '{{name}} ']) {
    expect(VARIABLE_TOKEN.test(token)).toBe(false);
  }
});

it('应用 TSPL 后补齐新变量并以 0 预览，已有定义保持不变', () => {
  const source = [
    'TEXT 0,0,"1",0,1,1,"%known% / %fresh% / %fresh%"',
    'BARCODE 0,20,"128",72,1,0,2,3,"##batch##"',
    'QRCODE 0,40,M,4,A,0,"#%qr#%"',
    'TEXT 0,60,"2",0,1,1,"{{template}}"',
  ].join('\n');
  const elements = parseTSPL(source).elements;
  const existing = [{ token: '%known%', preview: '原值' }];
  const variables = appendMissingVariables(elements, existing);
  expect(variables).toEqual([
    existing[0], { token: '%fresh%', preview: '0' },
    { token: '##batch##', preview: '0' }, { token: '#%qr#%', preview: '0' },
    { token: '{{template}}', preview: '0' },
  ]);
  expect(previewElement(elements[0], variables)).toMatchObject({ content: '原值 / 0 / 0' });
  expect(appendMissingVariables(elements, variables)).toBe(variables);
});

it('批量编辑文本按“变量=预览值”解析，忽略空行并报告行号错误', () => {
  expect(parseVariablesText('\n%order%=A=B\n  ##batch## = 2026 \n{{user}} = 张三\n')).toEqual({
    variables: [{ token: '%order%', preview: 'A=B' }, { token: '##batch##', preview: '2026' }, { token: '{{user}}', preview: '张三' }],
    error: null,
  });
  expect(parseVariablesText('%order%=1\nbadline').error).toContain('第 2 行');
  expect(parseVariablesText('bad=%name%=1').error).toContain('第 1 行');
  expect(parseVariablesText('%name%=').error).toContain('第 1 行');
  expect(parseVariablesText('%name%=1\n%name%=2').error).toContain('第 2 行');
});

it('批量编辑用 \\n 表示预览值换行、\\\\ 表示反斜杠，可无损往返', () => {
  const variables = [
    { token: '%addr%', preview: '第一行\n第二行' },
    { token: '%path%', preview: 'C:\\new\\' },
  ];
  const text = formatVariablesText(variables);
  expect(text).toBe('%addr%=第一行\\n第二行\n%path%=C:\\\\new\\\\');
  expect(parseVariablesText(text)).toEqual({ variables, error: null });
  expect(parseVariablesText('%addr%=第一行\\n第二行').variables).toEqual([{ token: '%addr%', preview: '第一行\n第二行' }]);
  expect(parseVariablesText('%addr%=\\n').error).toContain('第 1 行');
});

it('多行预览值替换后保留换行，二维码 TSPL 转义且导出原内容保留占位符', () => {
  const qr: LabelElement = { id: 'q', type: 'qrcode', x: 0, y: 0, ecc: 'M', cellWidth: 4, rotation: 0, content: '%addr%' };
  const variables = [{ token: '%addr%', preview: '第一行\n第二行' }];
  const shown = previewElement(qr, variables);
  expect(shown).toMatchObject({ content: '第一行\n第二行' });
  expect(generateTSPL(DEFAULT_LABEL, [shown])).toContain('"第一行\\[L]第二行"');
  expect(generateTSPL(DEFAULT_LABEL, [qr])).toContain('"%addr%"');
});

it('批量对比只对同预览值的改名生成映射，一次性同步画布占位符', () => {
  const previous = [
    { token: '%a%', preview: '1' },
    { token: '%b%', preview: '2' },
    { token: '%c%', preview: '3' },
  ];
  const next = [
    { token: '%b%', preview: '20' },
    { token: '%a2%', preview: '1' },
    { token: '%d%', preview: '30' },
  ];
  const result = diffVariables(previous, next);
  expect(result.variables).toBe(next);
  expect(result.renames).toEqual([['%a%', '%a2%']]);
  expect(renameTokens('%a% / %b% / %a2%', result.renames)).toBe('%a2% / %b% / %a2%');
});

it('同时改名不产生链式覆盖', () => {
  expect(renameTokens('%a% %b%', [['%a%', '%b%'], ['%b%', '%c%']])).toBe('%b% %c%');
});
