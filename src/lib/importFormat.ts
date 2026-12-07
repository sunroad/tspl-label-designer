import { TSPL_COMMANDS } from './tsplSyntax';

export type ImportFormat = 'tsc' | 'zpl';

const tsplLine = new RegExp(`^[ \\t]*(?:${TSPL_COMMANDS.map((command) => command.label).join('|')})(?=[ \\t]+\\S)`, 'im');
const zplLine = /^[ \t]*\^(?:XA|XZ|PW\d|LL\d|FO-?\d|FD|FS)/im;

export function detectImportFormat(text: string): ImportFormat | null {
  const source = text.replace(/^\uFEFF/, '');
  const isZpl = zplLine.test(source);
  const isTspl = tsplLine.test(source);
  if (isZpl === isTspl) return null;
  return isZpl ? 'zpl' : 'tsc';
}
