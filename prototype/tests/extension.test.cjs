const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHost, ready, until, sleep } = require('./helpers.cjs');

test('concurrent opens share a single pending editor and keep the latest explicit anchor', async t => {
  const host = await createHost(t, { beforeOpen: () => sleep(30) });
  const source = await host.file();
  await Promise.all([
    host.provider.open(host.Uri.file(source), 'old'),
    host.provider.open(host.Uri.file(source), 'chapter')
  ]);
  assert.equal(host.openCalls, 1);
  assert.equal(host.panels.filter(panel => !panel.disposed).length, 1);
  const panel = host.panels.find(item => !item.disposed);
  await ready(panel);
  await until(() => panel.webview.posted.some(message => message.type === 'jump'), 'initial anchor');
  assert.equal(panel.webview.posted.findLast(message => message.type === 'jump').id, 'chapter');
});

test('reopening a visible document preserves its payload and does not start another render', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  await ready(panel);
  const renders = panel.webview.posted.filter(message => message.type === 'render').length;
  await host.open(source);
  assert.equal(host.openCalls, 1);
  assert.equal(panel.webview.posted.filter(message => message.type === 'render').length, renders);
  assert(panel.reveals >= 1);
});

test('different directories with the same filename keep separate document identities', async t => {
  const host = await createHost(t);
  await host.open(await host.file('a/README.md', '# First'));
  await host.open(await host.file('b/README.md', '# Second'));
  assert.equal(host.panels.length, 2);
  const first = await ready(host.panels[0]);
  const second = await ready(host.panels[1]);
  assert.notEqual(first.path, second.path);
  assert.match(first.html, /First/);
  assert.match(second.html, /Second/);
});

test('deleted source keeps snapshot anchor navigation and code copying usable', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  const payload = await ready(panel);
  await fs.unlink(source);
  panel.receive({ type: 'refresh' });
  await until(() => panel.webview.posted.some(message => message.type === 'error'), 'stale snapshot');
  assert.equal(panel.webview.posted.findLast(message => message.type === 'error').stale, true);
  panel.receive({ type: 'link', version: payload.version, index: 0 });
  panel.receive({ type: 'copy', version: payload.version, index: 0 });
  await until(() => panel.webview.posted.some(message => message.type === 'jump') || host.errors.length, 'snapshot anchor');
  assert.deepEqual(host.errors, []);
  assert.equal(panel.webview.posted.findLast(message => message.type === 'jump').id, 'chapter');
  await until(() => host.copied.length === 1, 'snapshot copy');
  assert.equal(host.copied[0], payload.codeBlocks[0]);
});

test('refreshes replace the payload and reject messages for the previous content version', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  const before = await ready(panel);
  await fs.writeFile(source, '# Changed\n\n~~~text\nnew text\n~~~\n');
  panel.receive({ type: 'refresh' });
  await until(() => panel.webview.posted.filter(message => message.type === 'render').length === 2, 'refreshed content');
  const latest = panel.webview.posted.findLast(message => message.type === 'render').payload;
  assert(latest.version > before.version);
  assert.match(latest.html, /Changed/);
  panel.receive({ type: 'copy', version: before.version, index: 0 });
  panel.receive({ type: 'copy', version: latest.version, index: 0 });
  await until(() => host.copied.length === 1, 'new copy');
  assert.deepEqual(host.copied, ['new text\n']);
});

test('wrong tokens and out-of-range indexes cannot invoke host actions', async t => {
  const host = await createHost(t);
  const panel = await host.open(await host.file());
  const payload = await ready(panel);
  panel.receive({ type: 'copy', token: 'wrong', version: payload.version, index: 0 });
  panel.receive({ type: 'link', version: payload.version, index: 9999 });
  panel.receive({ type: 'copy', version: payload.version, index: -1 });
  await sleep(30);
  assert.equal(host.copied.length, 0);
  assert.equal(host.external.length, 0);
  assert.equal(host.openCalls, 1);
});

test('cross-document links use the reader and website links use the external browser', async t => {
  const host = await createHost(t);
  await host.file('target.md', '# Target');
  const panel = await host.open(await host.file('source.md', '# Source\n\n[Target](target.md#target)\n\n[Web](https://example.com/a)'));
  const payload = await ready(panel);
  panel.receive({ type: 'link', version: payload.version, index: 0 });
  await until(() => host.panels.length === 2, 'target reader');
  await ready(host.panels[1]);
  assert.equal(host.panels[1].webview.posted.findLast(message => message.type === 'jump').id, 'target');
  panel.receive({ type: 'link', version: payload.version, index: 1 });
  await until(() => host.external.length === 1, 'external browser');
  assert.deepEqual(host.external, ['https://example.com/a']);
});

test('closing during a refresh prevents later results and releases the document', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  panel.receive({ type: 'ready' });
  panel.dispose();
  await sleep(80);
  assert(!panel.webview.posted.some(message => message.type === 'render'));
  const reopened = await host.open(source);
  assert.notEqual(reopened, panel);
  await ready(reopened);
});

test('ordinary extension activation never updates global configuration', async t => {
  const host = await createHost(t, { prototype: true, ordinaryStorage: true });
  assert.equal(host.updates.length, 0);
  assert.equal(host.panels.length, 0);
});

test('a configuration policy error leaves reader commands registered', async t => {
  const host = await createHost(t, { prototype: true, rejectConfig: true });
  assert(host.commands.has('vscmdr.open'));
  const panel = await host.open(await host.file());
  await ready(panel);
  assert.equal(host.warnings.length, 1);
});

test('newer auto-update schemas are disabled using their string value', async t => {
  const host = await createHost(t, { prototype: true, autoUpdateDefault: 'on' });
  assert.deepEqual(host.updates, [['autoUpdate', 'off', 1]]);
  assert.equal(host.panels.filter(panel => panel.viewType === 'vscmdr.home').length, 1);
});

test('a failed open releases its reservation so the next request can succeed', async t => {
  let fail = true;
  const host = await createHost(t, { beforeOpen() { if (fail) { fail = false; throw new Error('open failed'); } } });
  const source = await host.file();
  await assert.rejects(host.open(source), /open failed/);
  const panel = await host.open(source);
  await ready(panel);
  assert.equal(host.openCalls, 2);
});

test('quick consecutive refreshes only publish the newest request', async t => {
  const host = await createHost(t);
  const source = await host.file();
  const panel = await host.open(source);
  await ready(panel);
  panel.receive({ type: 'refresh' });
  panel.receive({ type: 'refresh' });
  await until(() => panel.webview.posted.some(message => message.type === 'render' && message.payload.version === 3), 'latest refresh');
  assert(!panel.webview.posted.some(message => message.type === 'render' && message.payload.version === 2));
});

test('missing resources keep the Markdown body and expose a resource warning', async t => {
  const host = await createHost(t);
  const panel = await host.open(await host.file('images.md', '# Still readable\n\n![missing](missing.png)'));
  const payload = await ready(panel);
  assert.match(payload.html, /Still readable/);
  assert.equal(payload.images.length, 1);
  assert.deepEqual(payload.imageData, {});
  assert.match(payload.warnings.join(' '), /图片未加载/);
});
