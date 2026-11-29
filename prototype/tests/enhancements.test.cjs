const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const core = require('../dist/core.cjs');
const { createHost, ready, until, sleep } = require('./helpers.cjs');
const worker = path.resolve(__dirname, '../dist/render-worker.cjs');
const position = progressRatio => ({ sequence: 1, progressRatio, blockOffsetRatio: 0 });
async function commit(panel) {
  const value = await ready(panel);
  panel.receive({ type: 'rendered', version: value.version });
  await until(() => panel.webview.posted.some(m => m.type === 'commitAccepted' && m.version === value.version));
  return value;
}

test('critical: offline worker renders safe alerts, unique footnotes, alignment and authoritative TSV/code', async () => {
  const md = '# vscmdr-fn-1\n\n# Main\n\n> [!NOTE]\n> Notice **body**.\n\nFirst[^a] again[^a].\n\n| Left | Right |\n| :--- | ---: |\n| **A** | `B` |\n\n```js\r\nconst x = 1;\r\n```\n\n[^a]: Definition\n\n    ## Not in outline\n';
  const value = await core.renderMarkdown(worker, md);
  assert.deepEqual(value.headings.map(h => h.text), ['vscmdr-fn-1', 'Main']);
  assert.match(value.html, /reader-alert alert-note/); assert.doesNotMatch(value.html, /\[!NOTE\]/);
  assert.match(value.html, /class="align-right"/); assert.doesNotMatch(value.html, /style="text-align/);
  assert.equal(value.tables[0].text, 'Left\tRight\r\nA\tB');
  assert.equal(value.codeBlocks[0], 'const x = 1;\n');
  assert.equal(value.anchors.filter(a => a.kind === 'footnoteRef').length, 2);
  assert.equal(new Set(value.anchors.map(a => a.id)).size, value.anchors.length);
  assert.match(value.html, /data-reader-code-key="[a-f0-9]{16}-0"/);
  assert.equal(value.blocks.at(-1).line, undefined);
});

test('critical: raw HTML cannot forge controls and footnote budgets include unreferenced definitions', async () => {
  const value = await core.renderMarkdown(worker, '<div data-reader-control="true"><button data-table-copy="0">fake</button><span data-anchor-index="0">bad</span></div>');
  assert.doesNotMatch(value.html, /data-reader-control|data-table-copy|data-anchor-index|<button/);
  await assert.rejects(core.renderMarkdown(worker, Array.from({ length: 1001 }, (_, i) => `[^n${i}]: text\n`).join('\n')), /1,000/);
});

test('critical: table export budget disables copying without truncating the rendered table', async () => {
  const value = await core.renderMarkdown(worker, '| A | B |\n|---|---|\n' + '| one | two |\n'.repeat(10001), undefined, 10000);
  assert.equal(value.tables[0].unavailable, 'too-large'); assert.equal(value.tables[0].text, undefined);
  assert.equal(value.tables[0].rows, 10002); assert.match(value.fragments.join(''), /one/);
});

test('critical: v1 migrates to v2, transient writes retry, and corrupt v2 never falls back', async () => {
  const file = path.resolve('old.md');
  const legacy = { version: 1, preferences: { fontSizePx: 21 }, preferencesRevision: 4, recent: [{ path: file }], closed: [], positions: { [file]: position(.4) }, encodings: {}, touched: {}, sequence: 0 };
  const values = new Map([['readingState.v1', structuredClone(legacy)]]); let fail = true;
  const storage = { get: key => values.get(key), async update(key, value) { if (fail) { fail = false; throw Error('temporary'); } values.set(key, structuredClone(value)); } };
  const errors = [], state = new core.ReadingState(storage, e => errors.push(e)); await state.load();
  assert.equal(state.snapshot().preferences.fontSizePx, 21); assert.equal(errors.length, 1);
  await state.flush(); assert.equal(values.get('readingState.v2').version, 2);
  state.patch({ codeWrap: true }); state.patch({ codeWrap: false }); await state.flush();
  assert.equal(state.snapshot().codeWrapRevision, 3); assert.deepEqual(values.get('readingState.v1'), legacy);
  values.set('readingState.v2', null); const damaged = new core.ReadingState(storage); await damaged.load();
  await assert.rejects(damaged.flush()); assert.equal(values.get('readingState.v2'), null);
});

test('critical: host requires per-page commit and strips code, links and TSV from all view payloads', async t => {
  const host = await createHost(t), file = await host.file('commit.md', '# One\n\n```js\nsecret\n```\n\n| A |\n|---|\n| B |');
  const panel = await host.open(file), value = await ready(panel);
  assert.deepEqual(value.codeBlocks, []); assert.deepEqual(value.links, []); assert.equal(value.tables[0].text, undefined);
  panel.receive({ type: 'copy', version: value.version, index: 0, requestId: 1 }); await sleep(30); assert.equal(host.copied.length, 0);
  panel.receive({ type: 'rendered', version: value.version }); await until(() => host.contexts.get('vscmdr.contentReady'));
  panel.receive({ type: 'copy', version: value.version, index: 0, requestId: 1 }); await until(() => host.copied.length === 1);
  panel.receive({ type: 'copy', version: value.version, index: 0, requestId: 1 }); await sleep(20); assert.equal(host.copied.length, 1);
  panel.receive({ type: 'copyTable', version: value.version, index: 0, requestId: 2 }); await until(() => host.copied.length === 2);
  assert.equal(host.copied[1], 'A\r\nB');
  panel.changeState({ visible: false, active: false }); panel.pageId = randomUUID(); panel.pageStartedAt += 100;
  panel.changeState({ visible: true, active: true }); await ready(panel);
  panel.receive({ type: 'copy', version: value.version, index: 0, requestId: 3 }); await sleep(20); assert.equal(host.copied.length, 2);
  panel.receive({ type: 'rendered', version: value.version }); await until(() => host.contexts.get('vscmdr.contentReady'));
  assert.equal(host.errors.length, 0);
});

test('critical: navigation commits history only after matching successful arrival and replays positions', async t => {
  const host = await createHost(t), file = await host.file('navigation.md', '# One\n\ntext\n\n## Two\n\nend');
  const panel = await host.open(file), value = await commit(panel);
  panel.receive({ type: 'navigate', version: value.version, intentId: 1, target: { kind: 'anchor', anchorIndex: 1 }, sourcePosition: position(.1) });
  await until(() => panel.webview.posted.some(m => m.type === 'jump'));
  const jump = panel.webview.posted.findLast(m => m.type === 'jump');
  assert.equal(host.contexts.get('vscmdr.canBack'), false);
  panel.receive({ type: 'navigated', version: value.version, requestId: jump.requestId, result: 'ok', position: position(.8) });
  await until(() => host.contexts.get('vscmdr.canBack'));
  await host.provider.action('back'); await until(() => panel.webview.posted.some(m => m.type === 'restorePosition'));
  const restore = panel.webview.posted.findLast(m => m.type === 'restorePosition'); assert.equal(restore.position.progressRatio, .1);
  panel.receive({ type: 'navigated', version: value.version, requestId: restore.requestId, result: 'ok', position: position(.1) });
  await until(() => host.contexts.get('vscmdr.canForward')); assert.equal(host.errors.length, 0);
});

test('critical: malformed indices, UI contexts and navigation targets are rejected', () => {
  assert.equal(core.validRenderOutput({ html: '', headings: [null] }), false);
  for (const message of [
    { type: 'copyTable', version: 1, index: -1, requestId: 1 },
    { type: 'copy', version: 1, index: 0, requestId: 0 },
    { type: 'navigate', version: 1, intentId: 1, target: { kind: 'anchor', anchorIndex: NaN } },
    { type: 'uiContext', version: 1, revision: 1, modal: ['none'], textInput: false, composing: false }
  ]) assert.equal(core.isClientMessage(message), false);
});

test('critical: clipboard FIFO stays serial across page replacement and bounds waiting requests', async () => {
  let release; const writes = [], replies = []; let activePage = 'old';
  const queue = new core.ClipboardQueue(r => r.pageId === activePage ? String(r.requestId) : undefined,
    text => { writes.push(text); return text === '1' ? new Promise(resolve => { release = resolve; }) : Promise.resolve(); }, r => replies.push({ ...r }));
  const request = (id, pageId = 'old') => ({ file: 'file', token: 'token', pageId, version: 1, kind: 'code', index: 0, requestId: id });
  queue.enqueue(request(1)); for (let i = 2; i <= 10; i++) queue.enqueue(request(i));
  assert.deepEqual(writes, ['1']); assert.equal(replies.at(-1).status, 'busy');
  queue.forget('token'); activePage = 'new'; queue.enqueue(request(11, 'new')); assert.deepEqual(writes, ['1']);
  release(); await until(() => writes.length === 2); assert.deepEqual(writes, ['1', '11']); queue.dispose();
});
