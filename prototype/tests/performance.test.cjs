const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const core = require('../dist/core.cjs');
const { createHost, ready, until, sleep } = require('./helpers.cjs');
const worker = path.resolve(__dirname, '../dist/render-worker.cjs');

test('optimization: one worker reuses the parser without leaking a previous document into the next', async () => {
  const renderer = new core.MarkdownRenderer(worker);
  try {
    const first = await renderer.render('# Same\n\n![Image](a.png)\n\n[First](a.md)\n\n```js\nconst x = 1;\n```');
    const second = await renderer.render('# Same\n\n[Second](b.md)');
    assert.equal(first.images.length, 1); assert.equal(first.codeBlocks.length, 1);
    assert.equal(second.headings[0].id, 'same'); assert.deepEqual(second.links, ['b.md']);
    assert.deepEqual(second.images, []); assert.deepEqual(second.codeBlocks, []);
    assert.equal(renderer.diagnostics().workersStarted, 1);
  } finally { await renderer.dispose(); }
});

test('optimization: cancellation and timeout terminate a busy worker and the next job starts cleanly', async t => {
  const host = await createHost(t);
  const fixture = await host.file('worker.cjs', `const {parentPort}=require('node:worker_threads');
parentPort.on('message',m=>{if(m.markdown==='busy')while(true){};
parentPort.postMessage({id:m.id,ok:true,value:{html:m.markdown,headings:[],links:[],images:[],codeBlocks:[],anchors:[],tables:[]}})});`);
  const renderer = new core.MarkdownRenderer(fixture);
  try {
    const controller = new AbortController();
    const pending = renderer.render('busy', { signal: controller.signal });
    const rejection = assert.rejects(pending, /取消/);
    await until(() => renderer.diagnostics().running); controller.abort(); await rejection;
    assert.equal((await renderer.render('after cancel')).html, 'after cancel');
    await assert.rejects(renderer.render('busy', { timeoutMs: 60 }), /超时/);
    assert.equal((await renderer.render('after timeout')).html, 'after timeout');
    assert.equal(renderer.diagnostics().workersStarted, 3);
  } finally { await renderer.dispose(); }
});

test('optimization: hidden queued work cannot delay an active request and queued cancellation releases it', async () => {
  const renderer = new core.MarkdownRenderer(worker);
  let priority = 0;
  try {
    const hidden = renderer.render('# Hidden', { priority: () => priority });
    const paused = new AbortController();
    const cancelled = renderer.render('# Cancelled', { signal: paused.signal, priority: () => 0 });
    const rejection = assert.rejects(cancelled, /取消/); paused.abort(); await rejection;
    const active = await renderer.render('# Active', { priority: () => 3 });
    assert.match(active.html, /Active/); assert.equal(renderer.diagnostics().queued, 1);
    priority = 1; renderer.resume(); assert.match((await hidden).html, /Hidden/);
    assert.equal(renderer.diagnostics().workersStarted, 1);
  } finally { await renderer.dispose(); }
});

test('optimization: content is prepared before Webview ready and duplicate or recreated pages reuse it', async t => {
  const host = await createHost(t), file = await host.file();
  const panel = await host.open(file);
  await until(() => host.provider.diagnostics()[0]?.contentVersion === 1, 'prepared before ready');
  assert(!panel.webview.posted.some(message => message.type === 'render'));
  const payload = await ready(panel);
  assert.equal(payload.version, 1); assert.equal(host.provider.renderingDiagnostics().workersStarted, 1);
  const firstRender = panel.webview.posted.findIndex(message => message.type === 'render');
  assert(!panel.webview.posted.slice(firstRender + 1).some(message => message.type === 'loading' && message.version === payload.version));
  panel.receive({ type: 'ready' }); await sleep(20);
  assert.equal(panel.webview.posted.filter(message => message.type === 'render').length, 1);
  panel.changeState({ active: false, visible: false });
  panel.pageId = require('node:crypto').randomUUID(); panel.pageStartedAt++;
  panel.changeState({ active: true, visible: true }); panel.receive({ type: 'ready' });
  await until(() => panel.webview.posted.filter(message => message.type === 'render').length === 2);
  assert.equal(host.provider.renderingDiagnostics().workersStarted, 1);
});

test('optimization: existing template settings cause no startup writes and UI migration waits for display', async t => {
  const template = require('../profile-defaults.json');
  const host = await createHost(t, { prototype: true, initialConfig: template, autoUpdateDefault: 'on' });
  assert.equal(host.updates.length, 0);
  assert.equal(host.context.globalState.get('readingUiDefaultsVersion'), undefined);
  host.panels.find(panel => panel.viewType === 'vscmdr.home').receive({ type: 'ready' });
  await until(() => host.context.globalState.get('readingUiDefaultsVersion') === '0.4.0');
  assert.equal(host.updates.length, 0);
});

test('optimization: stream delivery is bounded, page-scoped and advances only at the requested offset', async t => {
  const host = await createHost(t), file = await host.file('stream.md', '# Stream\n\n' + 'A paragraph with **bold** text.\n\n'.repeat(6000));
  const panel = await host.open(file), payload = await ready(panel);
  assert(payload.stream.fragments > 5000); assert.equal(payload.fragments, undefined); assert.equal(payload.html, '');
  let offset = 0, text = '', requests = 0;
  while (offset < payload.stream.fragments) {
    const before = panel.webview.posted.filter(message => message.type === 'renderChunk').length;
    panel.receive({ type: 'renderChunkRequest', version: payload.version, offset });
    await until(() => panel.webview.posted.filter(message => message.type === 'renderChunk').length > before);
    const chunk = panel.webview.posted.findLast(message => message.type === 'renderChunk');
    assert.equal(chunk.offset, offset); assert(chunk.fragments.length <= 512);
    assert(chunk.fragments.join('').length <= 512 * 1024);
    text += chunk.fragments.join(''); offset = chunk.nextOffset; requests++;
    panel.receive({ type: 'renderChunkRequest', version: payload.version, offset: -1 });
    panel.receive({ type: 'renderChunkRequest', version: payload.version, offset, pageId: 'discarded-page' });
    await sleep(1);
    assert.equal(panel.webview.posted.filter(message => message.type === 'renderChunk').length, before + 1);
  }
  assert(requests > 1); assert.equal(panel.webview.posted.findLast(message => message.type === 'renderChunk').done, true);
  assert.equal((text.match(/data-reader-block=/g) ?? []).length, payload.stream.fragments);
});

test('optimization: hiding an in-flight large document terminates it and the active small document proceeds', async t => {
  const host = await createHost(t);
  const file = path.join(host.folder, 'background.md'), data = Buffer.alloc(32 * 1048576, 120);
  for (let i = 4094; i < data.length; i += 4096) { data[i] = 10; data[i + 1] = 10; }
  await fs.writeFile(file, data);
  const background = await host.open(file);
  await until(() => host.provider.renderingDiagnostics().running, 'large job started');
  background.changeState({ active: false, visible: false });
  const active = await host.open(await host.file('active.md', '# Foreground'));
  assert.match((await ready(active)).html, /Foreground/);
  assert(!background.webview.posted.some(message => message.type === 'render'));
  assert.equal(host.provider.renderingDiagnostics().running, false);
});

test('optimization: hidden snapshots are limited by both count and estimated content bytes', async t => {
  const host = await createHost(t); let previous;
  for (let i = 0; i < 5; i++) {
    previous?.changeState({ active: false, visible: false });
    const panel = await host.open(await host.file('cached-' + i + '.md', '# Cached ' + i));
    const payload = await ready(panel); panel.receive({ type: 'rendered', version: payload.version });
    previous = panel;
  }
  await sleep(10);
  assert.equal(host.provider.diagnostics().filter(item => item.contentVersion > 0).length, 4);
  assert.equal(host.provider.diagnostics()[0].contentVersion, 0);
  previous.changeState({ active: false, visible: false });
  const file = await host.file('over-cache-budget.md', '# Ordinary file\n\n' + ('x'.repeat(4094) + '\n\n').repeat(2048));
  const panel = await host.open(file), payload = await ready(panel);
  assert.equal(payload.large, false); panel.receive({ type: 'rendered', version: payload.version });
  panel.changeState({ active: false, visible: false }); host.provider.showHome();
  assert.equal(host.provider.diagnostics().find(item => item.path === file).contentVersion, 0);
});

test('optimization: a detected long line receives the large-document deadline while an explicit timeout stays bounded', async t => {
  const host = await createHost(t), file = await host.file('long-line.md', '# Input');
  const fixture = await host.file('long-worker.cjs', `const {parentPort}=require('node:worker_threads');
parentPort.on('message',m=>{parentPort.postMessage({id:m.id,stage:{bytes:300000,large:true}});
setTimeout(()=>parentPort.postMessage({id:m.id,ok:true,value:{html:'complete',headings:[],links:[],images:[],codeBlocks:[],anchors:[],tables:[],encoding:'utf-8',fingerprint:'a'.repeat(64),bytes:300000,large:true}}),3100)});`);
  const renderer = new core.MarkdownRenderer(fixture);
  try {
    assert.equal((await renderer.renderFile(file)).html, 'complete');
    await assert.rejects(renderer.renderFile(file, 'utf-8', { timeoutMs: 60 }), /超时/);
  } finally { await renderer.dispose(); }
});
