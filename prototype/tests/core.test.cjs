const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const core = require('../dist/core.cjs');
const workerPath = path.resolve(__dirname, '../dist/render-worker.cjs');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0rUAAAAASUVORK5CYII=', 'base64');
let folder;
let source;

before(async () => {
  folder = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-p0-test-'));
  await fs.mkdir(path.join(folder, 'docs'));
  source = path.join(folder, 'docs', '中文 文件.MD');
  await fs.writeFile(source, '\ufeff# 中文标题\n\n正文与 UTF-8 BOM。\n');
  await fs.writeFile(path.join(folder, '图片 空格.png'), png);
  await fs.writeFile(path.join(folder, 'busy-worker.cjs'), 'while (true) {}');
});

after(async () => {
  const resolved = path.resolve(folder);
  const relative = path.relative(path.resolve(os.tmpdir()), resolved);
  assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
  assert(path.basename(resolved).startsWith('vscmdr-p0-test-'));
  await fs.rm(resolved, { recursive: true, force: true });
});

test('opens a real uppercase Markdown path and normalizes equivalent paths', async () => {
  assert.equal(await core.canonicalMarkdown(source), await fs.realpath(source));
  assert.equal(await core.canonicalMarkdown(path.join(folder, 'docs', '..', 'docs', '中文 文件.MD')), await fs.realpath(source));
});

test('accepts markdown and mkd suffixes', async () => {
  for (const suffix of ['.markdown', '.mkd']) {
    const file = path.join(folder, 'extra' + suffix);
    await fs.writeFile(file, '# Extra');
    assert.equal(await core.canonicalMarkdown(file), await fs.realpath(file));
  }
});

test('decodes UTF-8 BOM without changing the source bytes', async () => {
  const before = await fs.readFile(source);
  assert.equal(await core.readMarkdown(source), '# 中文标题\n\n正文与 UTF-8 BOM。\n');
  assert.deepEqual(await fs.readFile(source), before);
});

test('rejects unsupported suffixes and missing files without creating them', async () => {
  const file = path.join(folder, 'unsupported.txt');
  await fs.writeFile(file, '# Text');
  await assert.rejects(core.canonicalMarkdown(file), /请选择/);
  const missing = path.join(folder, 'missing.md');
  await assert.rejects(core.canonicalMarkdown(missing));
  await assert.rejects(fs.stat(missing), { code: 'ENOENT' });
});

test('refuses a directory named with an md suffix', async () => {
  const directory = path.join(folder, 'folder.md');
  await fs.mkdir(directory);
  await assert.rejects(core.canonicalMarkdown(directory));
});

test('rejects non UTF-8 and binary documents', async () => {
  const gbk = path.join(folder, 'gbk.md');
  const binary = path.join(folder, 'binary.md');
  await fs.writeFile(gbk, Buffer.from([0xd6, 0xd0, 0xce, 0xc4]));
  await fs.writeFile(binary, Buffer.from([65, 0, 66]));
  await assert.rejects(core.readMarkdown(gbk), /UTF-8/);
  await assert.rejects(core.readMarkdown(binary), /二进制/);
});

test('enforces a byte limit before rendering and refuses overlong lines', async () => {
  const large = path.join(folder, 'large.md');
  const longLine = path.join(folder, 'line.md');
  await fs.writeFile(large, Buffer.alloc(core.MAX_DOCUMENT_BYTES + 1, 65));
  await fs.writeFile(longLine, 'A'.repeat(core.MAX_LARGE_LINE_BYTES + 1));
  await assert.rejects(core.readMarkdown(large), /上限/);
  await assert.rejects(core.readMarkdown(longLine), /单行.*上限/);
});

test('accepts CR-only line endings within the per-line budget', async () => {
  const file = path.join(folder, 'classic-lines.md');
  const text = 'a'.repeat(40_000) + '\r' + 'b'.repeat(40_000);
  await fs.writeFile(file, text);
  assert.equal(await core.readMarkdown(file), text);
});

test('cancels a file read before opening a file', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(core.readBounded(source, 1000, controller.signal), /取消/);
});

test('resolves parent images, Unicode, spaces and literal hash filenames', () => {
  const target = core.resolveReference(source, '../图片%20空格.png');
  assert.equal(target.kind, 'file');
  assert.equal(target.path, path.join(folder, '图片 空格.png'));
  const hash = core.resolveReference(source, './a%23b.md#中文标题');
  assert.equal(hash.path, path.join(folder, 'docs', 'a#b.md'));
  assert.equal(hash.fragment, '中文标题');
});

test('distinguishes an explicit top-of-document anchor from an ordinary open', () => {
  assert.equal(core.resolveReference(source, '#').fragment, '');
  assert.equal(core.resolveReference(source, './中文%20文件.MD').fragment, undefined);
});

test('allows website links and blocks executable protocols', () => {
  assert.equal(core.resolveReference(source, 'https://example.com').kind, 'web');
  assert.throws(() => core.resolveReference(source, 'command:workbench.action.files.save'), /协议/);
  assert.throws(() => core.resolveReference(source, 'javascript:alert(1)'), /协议/);
});

test('loads parent-directory raster images and rejects disguised HTML', async () => {
  const image = await core.loadLocalImage(source, '../图片%20空格.png');
  assert.match(image.data, /^data:image\/png;base64,/);
  assert.equal(image.bytes, png.length);
  await fs.writeFile(path.join(folder, 'fake.png'), '<script>alert(1)</script>');
  await assert.rejects(core.loadLocalImage(source, '../fake.png'), /本地图片/);
  await assert.rejects(core.loadLocalImage(source, 'https://example.com/image.png'), /本地图片/);
});

test('rejects oversized image dimensions and incomplete image headers', async () => {
  const huge = Buffer.from(png);
  huge.writeUInt32BE(20_000, 16);
  await fs.writeFile(path.join(folder, 'huge.png'), huge);
  await fs.writeFile(path.join(folder, 'truncated.png'), png.subarray(0, 8));
  await assert.rejects(core.loadLocalImage(source, '../huge.png'), /像素|尺寸/);
  await assert.rejects(core.loadLocalImage(source, '../truncated.png'));
});

test('rejects GIF frames that exceed a small logical canvas while allowing a valid GIF', async () => {
  const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
  const file = path.join(folder, 'frame.gif');
  await fs.writeFile(file, gif);
  assert.equal((await core.loadLocalImage(source, '../frame.gif')).pixels, 1);
  const descriptor = gif.indexOf(0x2c);
  assert(descriptor > 0); gif.writeUInt16LE(8192, descriptor + 5);
  await fs.writeFile(file, gif);
  await assert.rejects(core.loadLocalImage(source, '../frame.gif'), /帧尺寸/);
});

test('rejects WebP frames outside the canvas and incomplete animation headers', async () => {
  const riff = Buffer.alloc(54); riff.write('RIFF', 0); riff.writeUInt32LE(46, 4); riff.write('WEBPVP8X', 8);
  riff.writeUInt32LE(10, 16); riff[20] = 2; // one pixel extended canvas
  riff.write('ANMF', 30); riff.writeUInt32LE(16, 34); riff.writeUIntLE(8191, 44, 3);
  await fs.writeFile(path.join(folder, 'frame.webp'), riff);
  await assert.rejects(core.loadLocalImage(source, '../frame.webp'), /帧尺寸/);
  const short = riff.subarray(0, 46); short.writeUInt32LE(38, 4); short.writeUInt32LE(8, 34);
  await fs.writeFile(path.join(folder, 'frame.webp'), short);
  await assert.rejects(core.loadLocalImage(source, '../frame.webp'), /帧头不完整/);
});

test('validates APNG declared counts, actual frame rectangles and chunk boundaries', async () => {
  const chunk = (type, bytes) => { const b = Buffer.alloc(bytes.length + 12); b.writeUInt32BE(bytes.length); b.write(type, 4); bytes.copy(b, 8); return b; };
  const actl = Buffer.alloc(8); actl.writeUInt32BE(1);
  const fctl = Buffer.alloc(26); fctl.writeUInt32BE(1, 4); fctl.writeUInt32BE(1, 8);
  const file = path.join(folder, 'frame.png');
  const write = async (a, f) => fs.writeFile(file, Buffer.concat([png.subarray(0, 33), chunk('acTL', a), ...f.map(b => chunk('fcTL', b)), png.subarray(33)]));
  await write(actl, [fctl]); assert.equal((await core.loadLocalImage(source, '../frame.png')).pixels, 1);
  fctl.writeUInt32BE(8192, 4); await write(actl, [fctl]);
  await assert.rejects(core.loadLocalImage(source, '../frame.png'), /帧尺寸/);
  await write(actl, []); await assert.rejects(core.loadLocalImage(source, '../frame.png'), /帧数与声明/);
  actl.writeUInt32BE(0); await write(actl, []); await assert.rejects(core.loadLocalImage(source, '../frame.png'), /帧数无效/);
  const truncated = Buffer.from(png); truncated.writeUInt32BE(4000, 33); await fs.writeFile(file, truncated);
  await assert.rejects(core.loadLocalImage(source, '../frame.png'), /PNG 数据不完整/);
});

test('rejects network image paths including the document own share', () => {
  assert.throws(() => core.resolveImageReference(source, 'file://fileserver/share/image.png'), /网络共享/);
  if (process.platform === 'win32') {
    const unc = '\\\\fileserver\\share\\docs\\a.md';
    assert.throws(() => core.resolveImageReference(unc, '../image.png'), /网络共享/);
    assert.throws(() => core.resolveImageReference(unc, 'file://fileserver/other/image.png'), /网络共享/);
  }
});

test('renders actual Markdown, tables, highlighted code and unmodified copy text', async () => {
  const markdown = '# 示例\n\n**正文**\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n~~~js\nconst value = 1;\n~~~\n';
  const result = await core.renderMarkdown(workerPath, markdown);
  assert.match(result.html, /<strong>正文<\/strong>/);
  assert.match(result.html, /<table>/);
  assert.match(result.html, /hljs-keyword/);
  assert.equal(result.codeBlocks[0], 'const value = 1;\n');
  assert.equal(result.headings[0].text, '示例');
});

test('provides copy text for indented as well as fenced code blocks', async () => {
  const result = await core.renderMarkdown(workerPath, '    first();\n      nested();\n\n~~~text\nsecond();\n~~~\n');
  assert.deepEqual(result.codeBlocks, ['first();\n  nested();\n', 'second();\n']);
  assert.equal((result.html.match(/data-copy-id=/g) ?? []).length, 2);
});

test('rejects excessive parsed structure and heading counts', async () => {
  await assert.rejects(core.renderMarkdown(workerPath, '# heading\n'.repeat(core.MAX_HEADINGS + 1)), /标题/);
  await assert.rejects(core.renderMarkdown(workerPath, '- x\n'.repeat(Math.floor(core.MAX_RENDER_TOKENS / 6) + 2)), /结构|节点/);
});

test('generates unique namespaced heading IDs and ignores fenced false headings', async () => {
  const result = await core.renderMarkdown(workerPath, '# open\n# open\n# path\n\n~~~md\n# fake\n~~~');
  assert.deepEqual(result.headings.map(item => item.id), ['open', 'open-1', 'path']);
  assert.match(result.html, /id="vscmdr-heading-open"/);
  assert.doesNotMatch(result.html, /<h1[^>]+id="open"/);
  assert.equal(result.headings.length, 3);
});

test('escapes document HTML and stores image/link references outside HTML', async () => {
  const result = await core.renderMarkdown(workerPath, '<script>alert(1)</script>\n\n![图](../图片.png)\n\n[章节](other.md#title)');
  assert.doesNotMatch(result.html, /<script>/);
  assert.match(result.html, /&lt;script&gt;/);
  assert.deepEqual(result.images, [{ id: 0, href: '../%E5%9B%BE%E7%89%87.png' }]);
  assert.equal(result.links[0], 'other.md#title');
  assert.doesNotMatch(result.html, /src="\.\.\//);
});

test('validates Webview messages and rejects missing, negative or stale-shaped indexes', () => {
  assert(core.isClientMessage({ type: 'ready' }));
  assert(core.isClientMessage({ type: 'link', version: 1, index: 0, intentId: 1 }));
  assert(!core.isClientMessage({ type: 'save' }));
  assert(!core.isClientMessage({ type: 'copy', version: '1', index: 0 }));
  assert(!core.isClientMessage({ type: 'link', version: 1, index: -1 }));
});

test('timeout terminates a non-responsive worker', { timeout: 3000 }, async () => {
  await assert.rejects(
    core.renderMarkdown(path.join(folder, 'busy-worker.cjs'), '', undefined, 50), /超时/
  );
});

test('abort terminates an active worker and pre-aborted input never starts rendering', { timeout: 3000 }, async () => {
  const controller = new AbortController();
  const active = core.renderMarkdown(path.join(folder, 'busy-worker.cjs'), '', controller.signal);
  setTimeout(() => controller.abort(), 30);
  await assert.rejects(active, /取消/);
  await assert.rejects(core.renderMarkdown(workerPath, '# Text', controller.signal), /取消/);
});

test('malformed worker replies and unexpected exits reject without crashing the host', async () => {
  const malformed = path.join(folder, 'malformed-worker.cjs');
  const empty = path.join(folder, 'empty-worker.cjs');
  await fs.writeFile(malformed, "require('node:worker_threads').parentPort.postMessage(null)");
  await fs.writeFile(empty, '');
  await assert.rejects(core.renderMarkdown(malformed, ''), /数据无效/);
  await assert.rejects(core.renderMarkdown(empty, ''), /提前退出/);
});

test('render entry refuses oversized input and invalid timeouts', async () => {
  await assert.rejects(core.renderMarkdown(workerPath, 'x'.repeat(core.MAX_DOCUMENT_BYTES + 1)), /上限/);
  await assert.rejects(core.renderMarkdown(workerPath, '# Text', undefined, 0), /超时/);
});

test('reads and renders the actual specification documents without changing hashes', async () => {
  const root = path.resolve(__dirname, '../../docs');
  const names = (await fs.readdir(root)).filter(name => name.endsWith('.md'));
  assert(names.length >= 4);
  const hash = data => createHash('sha256').update(data).digest('hex');
  const beforeNames = await fs.readdir(root);
  for (const name of names) {
    const file = path.join(root, name);
    const before = hash(await fs.readFile(file));
    const markdown = await core.readMarkdown(file);
    const rendered = await core.renderMarkdown(workerPath, markdown);
    assert(rendered.html.length > 0 || rendered.fragments?.length > 0);
    assert.equal(hash(await fs.readFile(file)), before);
  }
  assert.deepEqual(await fs.readdir(root), beforeNames);
});
