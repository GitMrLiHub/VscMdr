import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const documentPath = path.resolve(root, '..', 'VscMdr_原型开发编码方案_v0.1.md');
const marker = '## 十八 P0 完整源码附录';
const files = [
  ['package.json', 'json'], ['tsconfig.json', 'json'],
  ['src/core.ts', 'typescript'], ['scripts/build.mjs', 'javascript'],
  ['src/protocol.ts', 'typescript'], ['src/files.ts', 'typescript'],
  ['src/render-worker.ts', 'typescript'], ['src/worker-client.ts', 'typescript'],
  ['src/shell.ts', 'typescript'], ['src/extension.ts', 'typescript'],
  ['src/webview.ts', 'typescript'], ['media/reader.css', 'css'],
  ['scripts/start.ps1', 'powershell'], ['.gitignore', 'text'],
  ['tests/core.test.cjs', 'javascript'], ['examples/docs/演示 文档.md', 'markdown'],
  ['examples/关联文档.md', 'markdown'], ['src/limits.ts', 'typescript'],
  ['tests/helpers.cjs', 'javascript'], ['tests/extension.test.cjs', 'javascript'],
  ['tests/webview.test.cjs', 'javascript'], ['tests/startup.test.cjs', 'javascript'],
  ['tests/vscode/run.cjs', 'javascript'], ['scripts/sync-doc.mjs', 'javascript'],
  ['README.md', 'markdown']
];
const original = (await readFile(documentPath, 'utf8')).replace(/\r\n/g, '\n');
const markers = [...original.matchAll(/^## 十八 P0 完整源码附录$/gm)];
if (markers.length !== 1) {
  throw new Error('The coding plan must contain exactly one source appendix marker.');
}
const offset = markers[0].index;
let appendix = marker + '\n\n'
  + '以下 25 个文本文件直接取自随附工程。锁文件与二进制 PNG 随工程提供，不在附录展开；node_modules、dist、测试运行缓存和验证结果不作为源码展开。\n\n'
  + '本节由 `npm run docs:sync` 生成，使用 `npm run docs:check` 检查一致性。代码覆盖 P0 与验证工具；P1 至 P3 仍按第十三节实施。\n\n';
for (let index = 0; index < files.length; index++) {
  const [name, language] = files[index];
  const source = (await readFile(path.join(root, name), 'utf8')).replace(/\r\n/g, '\n');
  const runs = [...source.matchAll(/~{3,}/g)].map(match => match[0].length);
  const fence = '~'.repeat(Math.max(6, ...runs.map(length => length + 1)));
  const href = ['prototype', ...name.split('/')].map(encodeURIComponent).join('/');
  appendix += '### 文件 ' + String(index + 1).padStart(2, '0') + '\n\n'
    + '[' + name + '](' + href + ')\n\n' + fence + language + '\n'
    + source + (source.endsWith('\n') ? '' : '\n') + fence + '\n\n';
}
const updated = original.slice(0, offset) + appendix;
if (process.argv.includes('--check')) {
  if (original !== updated) throw new Error('Source appendix is stale. Run npm run docs:sync.');
  console.log('All ' + files.length + ' source appendix entries match the project files.');
} else {
  await writeFile(documentPath, updated, 'utf8');
  console.log('Updated ' + files.length + ' source appendix entries.');
}
