const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const iconv = require('iconv-lite');
const core = require('../dist/core.cjs');
const { createHost, ready, until } = require('./helpers.cjs');

test('critical: dedicated UI migration hides trust prompts without changing reading preferences or ordinary VS Code', async t => {
  const host = await createHost(t, { prototype: true });
  await until(() => host.context.globalState.get('readingUiDefaultsVersion') === '0.4.0', 'deferred UI migration');
  for (const [key, value] of [['security.workspace.trust.startupPrompt', 'never'], ['security.workspace.trust.banner', 'never'],
    ['security.workspace.trust.untrustedFiles', 'open'], ['workbench.iconTheme', 'vscmdr-file-icons']]) {
    assert(host.updates.some(update => update[0] === key && update[1] === value));
  }
  assert(!host.updates.some(update => /fontSize|outlineWidth|trust.enabled/.test(update[0])));
  assert.equal(host.context.globalState.get('readingUiDefaultsVersion'), '0.4.0');
});

test('critical: large files select their mode automatically and a real 64 MiB document renders without a duplicate HTML string', { timeout: 90000 }, async t => {
  const host = await createHost(t);
  let last;
  for (const mib of [20, 32, 64]) {
    const data = Buffer.alloc(mib * 1048576, 120);
    for (let offset = 4094; offset < data.length; offset += 4096) { data[offset] = 10; data[offset + 1] = 10; }
    data.write('# Large document\n\n');
    data.write('END-OF-DOCUMENT', data.length - 20);
    const file = path.join(host.folder, 'large-' + mib + '.md');
    await fs.writeFile(file, data);
    const document = await core.readMarkdownDetailed(file);
    assert.equal(document.bytes, data.length);
    assert.equal(document.large, mib > 20);
    assert(document.text.includes('END-OF-DOCUMENT'));
    if (mib === 64) last = document;
  }
  const worker = path.resolve(__dirname, '../dist/render-worker.cjs');
  const output = await core.renderMarkdown(worker, last.text, undefined, 30000, true);
  assert.equal(output.html, '');
  assert(output.fragments.length > 16000);
  assert(output.fragments.at(-1).includes('END-OF-DOCUMENT'));
  console.log('64 MiB render: ' + output.fragments.length + ' complete blocks');
  const controller = new AbortController();
  const cancelled = core.renderMarkdown(worker, last.text, controller.signal, 30000, true);
  controller.abort();
  await assert.rejects(cancelled, /取消/);
  const oversized = path.join(host.folder, 'oversized.md');
  const handle = await fs.open(oversized, 'w');
  await handle.truncate(64 * 1048576 + 1); await handle.close();
  await assert.rejects(core.readMarkdownDetailed(oversized), /64 MiB/);
});

test('critical: long lines switch mode automatically while the hard single-line budget remains bounded', async t => {
  const host = await createHost(t);
  const file = await host.file('line.md', 'x'.repeat(300000));
  assert.equal((await core.readMarkdownDetailed(file)).large, true);
  await fs.writeFile(file, 'x'.repeat(1048577));
  await assert.rejects(core.readMarkdownDetailed(file), /1 MiB/);
});

test('critical: encoding is persisted only after the matching DOM commit and failed attempts retain the saved encoding', async t => {
  const host = await createHost(t);
  const file = await host.file('gbk.md');
  await fs.writeFile(file, iconv.encode('# 中文编码\n', 'gbk'));
  const panel = await host.open(file); panel.receive({ type: 'ready' });
  await until(() => panel.webview.posted.some(m => m.type === 'error'));
  panel.receive({ type: 'encoding', encoding: 'gbk' });
  await until(() => panel.webview.posted.some(m => m.type === 'render'));
  assert.equal(host.context.globalState.get('readingState.v1')?.encodings[file], undefined);
  const payload = panel.webview.posted.findLast(m => m.type === 'render').payload;
  panel.receive({ type: 'rendered', version: payload.version });
  await until(() => host.context.globalState.get('readingState.v1')?.encodings[file] === 'gbk');
  const previousErrors = panel.webview.posted.filter(m => m.type === 'error').length;
  panel.receive({ type: 'encoding', encoding: 'utf-8' });
  await until(() => panel.webview.posted.filter(m => m.type === 'error').length > previousErrors);
  assert.equal(host.context.globalState.get('readingState.v1').encodings[file], 'gbk');
});

test('critical: removing a recent entry preserves its position and encoding', async t => {
  const host = await createHost(t), file = await host.file();
  const panel = await host.open(file), payload = await ready(panel);
  panel.receive({ type: 'rendered', version: payload.version });
  panel.receive({ type: 'position', version: payload.version, position: { sequence: 1, blockOffsetRatio: 0, progressRatio: 0.6 } });
  await host.provider.shutdown();
  panel.receive({ type: 'removeRecent', path: file });
  await until(() => host.context.globalState.get('readingState.v1')?.recent.length === 0);
  const saved = host.context.globalState.get('readingState.v1');
  assert.equal(saved.positions[file].progressRatio, 0.6); assert.equal(saved.encodings[file], 'utf-8');
  assert.equal(await fs.readFile(file, 'utf8'), '# Chapter\n\n[Go](#chapter)\n\n~~~js\nconst value = 1;\n~~~\n');
});

test('critical: the image queue prioritizes active work and cancels queued hidden work', async () => {
  const queue = new core.ResourceQueue(), controller = new AbortController(), hidden = new AbortController();
  const order = [];
  let release;
  const first = queue.enqueue(controller.signal, () => 1, async () => { await new Promise(resolve => { release = resolve; }); order.push('first'); });
  const background = queue.enqueue(controller.signal, () => 1, async () => order.push('background'));
  const active = queue.enqueue(controller.signal, () => 2, async () => order.push('active'));
  const paused = queue.enqueue(hidden.signal, () => 0, async () => assert.fail('hidden task ran'));
  const rejection = assert.rejects(paused, /取消/); hidden.abort(); release();
  await Promise.all([first, background, active, rejection]);
  assert.deepEqual(order, ['first', 'active', 'background']);
});

test('critical: returning home releases a hidden large document snapshot', async t => {
  const host = await createHost(t), file = await host.file('large-line.md', 'x'.repeat(300000));
  const panel = await host.open(file), payload = await ready(panel);
  assert.equal(payload.large, true);
  panel.receive({type:'rendered',version:payload.version});
  panel.changeState({active:false,visible:false});
  host.provider.showHome();
  assert.equal(host.provider.diagnostics().find(item=>item.path===file).contentVersion, 0);
});
