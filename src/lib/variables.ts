import type { LabelElement } from '../types';

export interface VariableDefinition {
  token: string;
  preview: string;
}

export const VARIABLE_TOKEN = /^(?:([!#$%&*+./:;=?@^|~-]{1,4})[A-Za-z_][A-Za-z0-9_]*\1|\{\{[A-Za-z_][A-Za-z0-9_]*\}\})$/;
const STORAGE_KEY = 'tspl:variables';

export function loadVariables(): VariableDefinition[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    const seen = new Set<string>();
    return stored.filter((item): item is VariableDefinition => {
      if (!item || typeof item.token !== 'string' || typeof item.preview !== 'string' ||
          !VARIABLE_TOKEN.test(item.token) || !item.preview.trim() || seen.has(item.token)) return false;
      seen.add(item.token);
      return true;
    });
  } catch {
    return [];
  }
}

export function saveVariables(variables: VariableDefinition[]): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(variables)); } catch { /* 存储不可用时仅保留本次会话 */ }
}

/** 从已解析的内容字段补齐变量，保留已有变量的预览值和顺序。 */
export function appendMissingVariables(elements: LabelElement[], variables: VariableDefinition[]): VariableDefinition[] {
  const seen = new Set(variables.map(({ token }) => token));
  const added: VariableDefinition[] = [];
  const tokens = /([!#$%&*+./:;=?@^|~-]{1,4})[A-Za-z_][A-Za-z0-9_]*\1|\{\{[A-Za-z_][A-Za-z0-9_]*\}\}/g;
  for (const el of elements) {
    if (!('content' in el)) continue;
    for (const match of el.content.matchAll(tokens)) {
      const token = match[0];
      if (seen.has(token)) continue;
      seen.add(token);
      added.push({ token, preview: '0' });
    }
  }
  return added.length ? [...variables, ...added] : variables;
}

/** 一次扫描完成全部替换：较长占位符优先，替换结果不再递归展开。 */
function replaceTokens(content: string, replacements: [string, string][]): string {
  if (!replacements.length) return content;
  const values = new Map(replacements);
  const pattern = new RegExp([...values.keys()].sort((a, b) => b.length - a.length)
    .map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  return content.replace(pattern, (token) => values.get(token)!);
}

/** 只替换已定义的占位符；未定义的内容保持原样，且替换值不再递归展开。 */
export function resolvePreview(content: string, variables: VariableDefinition[]): string {
  return replaceTokens(content, variables.map(({ token, preview }) => [token, preview]));
}

/** 同步替换画布内容中的变量名（批量改名时一次性替换，避免链式覆盖）。 */
export function renameTokens(content: string, renames: [string, string][]): string {
  return replaceTokens(content, renames);
}

/** 生成批量编辑文本：每行“变量=预览值”；预览值中的换行写作 \n、反斜杠写作 \\，保证每条变量仍占一行。 */
export function formatVariablesText(variables: VariableDefinition[]): string {
  return variables.map(({ token, preview }) => `${token}=${preview.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n')}`).join('\n');
}

/** 解析批量编辑文本：每行“变量=预览值”，空行忽略；预览值中的 \n 还原为换行、\\ 还原为反斜杠。 */
export function parseVariablesText(text: string): { variables: VariableDefinition[]; error: string | null } {
  const variables: VariableDefinition[] = [];
  const seen = new Set<string>();
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line) continue;
    const separator = line.indexOf('=');
    if (separator < 0) return { variables: [], error: `第 ${index + 1} 行缺少 “=”，格式应为 变量=预览值` };
    const token = line.slice(0, separator).trim();
    // 还原 \n 与 \\；其余反斜杠保持原样
    const preview = line.slice(separator + 1).trim().replace(/\\([\\n])/g, (_, ch: string) => (ch === 'n' ? '\n' : '\\'));
    if (!VARIABLE_TOKEN.test(token)) {
      return { variables: [], error: `第 ${index + 1} 行变量格式无效：${token}（如 %name%、##name##、{{name}}）` };
    }
    if (!preview.trim()) return { variables: [], error: `第 ${index + 1} 行预览值不能为空` };
    if (seen.has(token)) return { variables: [], error: `第 ${index + 1} 行变量重复：${token}` };
    seen.add(token);
    variables.push({ token, preview });
  }
  return { variables, error: null };
}

/** 对比新旧变量：被移除且唯一同预览值的新变量视为改名，用于同步画布占位符。 */
export function diffVariables(previous: VariableDefinition[], next: VariableDefinition[]): {
  variables: VariableDefinition[];
  renames: [string, string][];
} {
  const previousTokens = new Set(previous.map(({ token }) => token));
  const nextTokens = new Set(next.map(({ token }) => token));
  const removed = previous.filter(({ token }) => !nextTokens.has(token));
  const added = next.filter(({ token }) => !previousTokens.has(token));
  const renames: [string, string][] = [];
  const used = new Set<string>();
  for (const item of added) {
    const matches = removed.filter(({ token, preview }) => !used.has(token) && preview === item.preview);
    if (matches.length !== 1) continue;
    used.add(matches[0].token);
    renames.push([matches[0].token, item.token]);
  }
  return { variables: next, renames };
}

export function previewElement(el: LabelElement, variables: VariableDefinition[]): LabelElement {
  if ('content' in el) {
    const content = resolvePreview(el.content, variables);
    return content === el.content ? el : { ...el, content };
  }
  return el;
}
