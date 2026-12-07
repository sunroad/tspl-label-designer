import { spawnSync } from 'node:child_process';
import { readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const { name, version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const archive = join(root, `${name}-${version}.zip`);
const temporary = `${archive}.tmp-${process.pid}`;

try {
  const result = spawnSync('zip', ['-q', '-r', temporary, '.'], {
    cwd: join(root, 'dist'),
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  else {
    renameSync(temporary, archive);
    console.log(`发布包已生成：${archive}`);
  }
} finally {
  rmSync(temporary, { force: true });
}
