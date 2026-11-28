import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';

const release = process.argv.includes('--release');
await mkdir('dist/webview', { recursive: true });
await build({
  entryPoints: { extension: 'src/extension.ts', 'render-worker': 'src/render-worker.ts', core: 'src/core.ts' },
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22.12',
  external: ['vscode'],
  sourcemap: !release,
  minify: release
});
await build({
  entryPoints: ['src/webview.ts'],
  outfile: 'dist/webview/main.js',
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  minify: release
});
await copyFile('media/reader.css', 'dist/webview/reader.css');
await copyFile('icons/markdown.svg', 'dist/webview/markdown.svg');
await copyFile('node_modules/highlight.js/styles/github-dark.css', 'dist/webview/code-dark.css');
await copyFile('node_modules/highlight.js/styles/github.css', 'dist/webview/code-light.css');
console.log('Built extension, worker and offline Webview assets.');
