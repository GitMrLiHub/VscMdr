const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { createHost, commit: ready, until, sleep } = require('./helpers.cjs');

test('rename: the legacy managed title migrates without changing reading preferences', async t => {
  const host = await createHost(t, { prototype: true,
    initialConfig: { 'window.title': '${activeEditorShort}${separator}VscMdr' } });
  assert(host.updates.some(update => update[0] === 'window.title' && update[1] === '${activeEditorShort}${separator}VscMdR'));
  assert(!host.updates.some(update => /fontSize|outlineWidth/.test(update[0])));
});

test('rename: a user-defined window title is preserved', async t => {
  const host = await createHost(t, { prototype: true, initialConfig: { 'window.title': 'My Markdown desk' },
    initialState: { profileDefaultsVersion: undefined } });
  host.panels.find(panel => panel.viewType === 'vscmdr.home').receive({ type: 'ready' });
  await until(() => host.context.globalState.get('profileDefaultsVersion') === '0.3.3', 'legacy layout migration');
  assert(!host.updates.some(update => update[0] === 'window.title'));
});

test('default app registration invokes the native launcher with the active isolated data directory', async t => {
  const host=await createHost(t,{prototype:true});
  await host.commands.get('vscmdr.registerDefault')();
  assert.equal(host.launches.length,1); const launch=host.launches[0];
  assert.equal(launch.file,path.join(host.folder,'安装 目录','VscMdR.exe'));
  assert.deepEqual(launch.args,['--quiet','--data-dir',host.folder,'--set-default']);
  assert.equal(launch.settings.windowsHide,true); assert(launch.settings.timeout>0); assert(!launch.settings.shell);
  assert.equal(host.errors.length,0); assert.match(host.information[0],/Windows.*默认应用/);
});

test('default registration is unavailable from an ordinary VS Code window', async t => {
  const host=await createHost(t); await host.commands.get('vscmdr.registerDefault')();
  assert.equal(host.launches.length,0); assert.match(host.errors[0],/专用阅读窗口/);
});

test('a missing launcher cannot report successful default app registration', async t => {
  const host=await createHost(t,{prototype:true,missingLauncher:true}); await host.commands.get('vscmdr.registerDefault')();
  assert.equal(host.launches.length,0); assert.equal(host.information.length,0); assert.match(host.errors[0],/找不到.*启动器/);
});

test('native registration failures are visible without claiming the default has changed', async t => {
  const host=await createHost(t,{prototype:true,rejectLauncher:'无法写入当前用户的打开方式。'});
  await host.commands.get('vscmdr.registerDefault')(); assert.equal(host.launches.length,1);
  assert.equal(host.information.length,0); assert.match(host.errors[0],/无法写入当前用户/);
});

test('moving or removing the launcher reports a recovery instruction instead of launching another app', async t => {
  const host=await createHost(t,{prototype:true}); await fs.unlink(process.env.VSCMDR_LAUNCHER_PATH);
  await host.commands.get('vscmdr.registerDefault')(); assert.equal(host.launches.length,0);
  assert.equal(host.information.length,0); assert.match(host.errors[0],/不可访问或已移动/);
});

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
  const payload = await ready(panel);
  assert.equal(payload.anchors[payload.initialNavigation.target.anchorIndex].id, 'chapter');
});

test('a slow earlier open cannot replace the document selected by a later request', async t => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const host = await createHost(t, { beforeOpen: uri => path.basename(uri.fsPath) === 'slow.md' ? gate : undefined });
  const slow = await host.file('slow.md'), last = await host.file('last.md');
  const pending = host.open(slow);
  try {
    await until(() => host.openCalls === 1, 'slow request started');
    await host.open(last); release(); await pending;
    assert.equal(host.revealed.at(-1), 'last.md');
    assert(!host.revealed.includes('slow.md'));
  } finally { release(); }
});

test('polling recovers an initially invalid document when filesystem watching is unavailable', async t => {
  const host = await createHost(t, { disableWatch: true });
  const file = await host.file('recover.md'); await fs.writeFile(file, Buffer.from([0xff, 0xff]));
  const panel = await host.open(file); panel.receive({ type: 'ready' });
  await until(() => panel.webview.posted.some(message => message.type === 'error'), 'initial decoding error');
  await fs.writeFile(file, '# Recovered\n\nValid UTF-8 now.');
  await until(() => panel.webview.posted.some(message => message.type === 'render'), 'poll-only recovery', 8000);
  assert.match(panel.webview.posted.findLast(message => message.type === 'render').payload.html, /Recovered/);
});

test('a decode failure before the page is ready still reports the canonical path', async t => {
  const host = await createHost(t), file = await host.file('early-gbk.md');
  const bytes = Buffer.from([0xd6, 0xd0, 0xce, 0xc4]); await fs.writeFile(file, bytes);
  const panel = await host.open(file);
  await until(() => host.log.some(line => line.includes('DECODE_FAILED')), 'failure before ready');
  panel.receive({ type: 'ready' });
  await until(() => panel.webview.posted.some(message => message.type === 'error'), 'initial error page');
  assert.equal(panel.webview.posted.findLast(message => message.type === 'error').path, file);
  assert.deepEqual(await fs.readFile(file), bytes);
});

test('a superseded restore request keeps the recently closed record available', async t => {
  let block = false, release; const gate = new Promise(resolve => { release = resolve; });
  const host = await createHost(t, { beforeOpen: uri => block && path.basename(uri.fsPath) === 'restored.md' ? gate : undefined });
  const file = await host.file('restored.md'), other = await host.file('selected.md');
  const panel = await host.open(file), payload = await ready(panel); panel.receive({type:'rendered',version:payload.version});
  await until(() => host.context.globalState.get('readingState.v2')?.recent.length === 1, 'read recorded');
  panel.dispose(); await until(() => host.context.globalState.get('readingState.v2')?.closed.length === 1, 'closed recorded');
  block = true; const pending = host.provider.action('restore');
  try {
    await until(() => host.openCalls === 2, 'restore opening'); await host.open(other); release(); await pending;
    await host.provider.shutdown();
    assert.equal(host.context.globalState.get('readingState.v2').closed[0].path, file);
    assert.equal(host.revealed.at(-1), 'selected.md');
  } finally { release(); }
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
  panel.receive({ type: 'link', version: payload.version, index: 0, intentId: 1 });
  panel.receive({ type: 'copy', version: payload.version, index: 0, requestId: 1 });
  await until(() => panel.webview.posted.some(message => message.type === 'jump') || host.errors.length, 'snapshot anchor');
  assert.deepEqual(host.errors, []);
  assert.equal(payload.anchors[panel.webview.posted.findLast(message => message.type === 'jump').target.anchorIndex].id, 'chapter');
  await until(() => host.copied.length === 1, 'snapshot copy');
  assert.equal(host.copied[0], 'const value = 1;\n');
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
  panel.receive({ type: 'rendered', version: latest.version });
  await until(() => panel.webview.posted.some(message => message.type === 'commitAccepted' && message.version === latest.version));
  panel.receive({ type: 'copy', version: before.version, index: 0, requestId: 1 });
  panel.receive({ type: 'copy', version: latest.version, index: 0, requestId: 2 });
  await until(() => host.copied.length === 1, 'new copy');
  assert.deepEqual(host.copied, ['new text\n']);
});

test('failed DOM staging keeps the previously displayed code actions usable', async t => {
  const host = await createHost(t);
  const source = await host.file(); const panel = await host.open(source); const before = await ready(panel);
  panel.receive({ type: 'rendered', version: before.version });
  await fs.writeFile(source, '# Changed\n\n~~~text\nreplacement\n~~~'); panel.receive({ type: 'refresh' });
  await until(() => panel.webview.posted.filter(message => message.type === 'render').length === 2, 'pending DOM');
  const latest = panel.webview.posted.findLast(message => message.type === 'render').payload;
  panel.receive({ type: 'copy', version: before.version, index: 0, requestId: 1 });
  await until(() => host.copied.length === 1, 'displayed code remains authoritative');
  panel.receive({ type: 'renderFailed', version: latest.version, message: 'DOM budget exceeded' });
  await until(() => panel.webview.posted.some(message => message.type === 'error' && message.stale), 'staging failure');
  panel.receive({ type: 'copy', version: before.version, index: 0, requestId: 2 });
  await until(() => host.copied.length === 2, 'old snapshot copy');
  assert.deepEqual(host.copied, ['const value = 1;\n', 'const value = 1;\n']);
});

test('cancel before the first render reports failure and permits a later retry', async t => {
  const host = await createHost(t); const panel = await host.open(await host.file());
  panel.receive({ type: 'ready' }); panel.receive({ type: 'cancel' });
  await until(() => panel.webview.posted.some(message => message.type === 'error' && /取消/.test(message.message)), 'cancelled render');
  panel.receive({ type: 'refresh' });
  await until(() => panel.webview.posted.some(message => message.type === 'render'), 'retry render');
});

test('messages from a replaced page instance cannot overwrite position or invoke copy', async t => {
  const host = await createHost(t); const source = await host.file(); const panel = await host.open(source); const payload = await ready(panel);
  const oldId = panel.pageId, oldStarted = panel.pageStartedAt;
  panel.pageId = 'fresh-page-instance'; panel.pageStartedAt += 1; panel.receive({ type: 'ready' });
  await until(() => panel.webview.posted.some(message => message.type === 'bootstrap' && message.pageId === panel.pageId), 'new page bound');
  await ready(panel);
  panel.receive({ type: 'position', version: payload.version, position: { sequence: 1, progressRatio: 0.75, blockOffsetRatio: 0 } });
  panel.receive({ type: 'ready', pageId: oldId, pageStartedAt: oldStarted });
  panel.receive({ type: 'position', pageId: oldId, pageStartedAt: oldStarted, version: payload.version, position: { sequence: 2, progressRatio: 0.01, blockOffsetRatio: 0 } });
  panel.receive({ type: 'copy', pageId: oldId, pageStartedAt: oldStarted, version: payload.version, index: 0, requestId: 1 });
  await host.provider.shutdown();
  const state = host.context.globalState.get('readingState.v2');
  assert.equal(state.positions[source].progressRatio, 0.75); assert.equal(host.copied.length, 0);
});

test('wrong tokens and out-of-range indexes cannot invoke host actions', async t => {
  const host = await createHost(t);
  const panel = await host.open(await host.file());
  const payload = await ready(panel);
  panel.receive({ type: 'copy', token: 'wrong', version: payload.version, index: 0, requestId: 1 });
  panel.receive({ type: 'link', version: payload.version, index: 9999, intentId: 1 });
  panel.receive({ type: 'copy', version: payload.version, index: -1, requestId: 2 });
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
  panel.receive({ type: 'link', version: payload.version, index: 0, intentId: 1 });
  await until(() => host.panels.length === 2, 'target reader');
  const target = await ready(host.panels[1]);
  assert.equal(target.anchors[target.initialNavigation.target.anchorIndex].id, 'target');
  panel.receive({ type: 'link', version: payload.version, index: 1, intentId: 2 });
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
  panel.receive({ type: 'rendered', version: panel.webview.posted.findLast(message => message.type === 'render').payload.version });
  await until(() => host.warnings.length === 1, 'deferred configuration policy warning');
  assert.equal(host.warnings.length, 1);
});

test('newer auto-update schemas are disabled using their string value', async t => {
  const host = await createHost(t, { prototype: true, autoUpdateDefault: 'on', initialState: { readingUiDefaultsVersion: '0.4.0' } });
  host.panels.find(panel => panel.viewType === 'vscmdr.home').receive({ type: 'ready' });
  await until(() => host.updates.length === 1, 'deferred update policy');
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
  await until(() => panel.webview.posted.some(message => message.type === 'resourcesDone'), 'resource warning');
  assert.match(panel.webview.posted.findLast(message => message.type === 'resourcesDone').warnings.join(' '), /图片未加载/);
});

test('native titlebar Open ignores the editor URI arguments and opens the picker', async t => {
  const host = await createHost(t);
  const source = await host.file();
  await host.commands.get('vscmdr.open')(host.Uri.file(source), { groupId: 1 });
  assert.equal(host.dialogs.length, 1);
  assert.equal(host.dialogs[0].canSelectMany, true);
  assert.equal(host.openCalls, 0);
});

test('native actions queue for the document page without falling back to a ready home page', async t => {
  const host = await createHost(t, { prototype: true });
  const home = host.panels.find(p => p.viewType === 'vscmdr.home');
  home.receive({ type: 'ready' });
  await until(() => home.webview.posted.some(m => m.type === 'bootstrap'), 'home ready');
  const panel = await host.open(await host.file());
  await host.commands.get('vscmdr.settings')();
  assert(!panel.webview.posted.some(m => m.type === 'ui'));
  assert(!home.webview.posted.some(m => m.type === 'ui'));
  await ready(panel);
  assert.equal(panel.webview.posted.findLast(m => m.type === 'ui').action, 'settings');
  await host.commands.get('vscmdr.find')();
  assert.equal(panel.webview.posted.findLast(m => m.type === 'ui').action, 'find');
});

test('native action enablement follows document history and active home state', async t => {
  const host = await createHost(t);
  assert.equal(host.contexts.get('vscmdr.documentActive'), false);
  await host.file('target.md', '# Target');
  const panel = await host.open(await host.file('source.md', '# Source\n\n[Target](target.md)'));
  const payload = await ready(panel);
  assert.equal(host.contexts.get('vscmdr.documentActive'), true);
  assert.equal(host.contexts.get('vscmdr.canBack'), false);
  const origin = { sequence: 1, progressRatio: 0, blockOffsetRatio: 0 };
  panel.receive({ type: 'link', version: payload.version, index: 0, intentId: 1, sourcePosition: origin });
  await until(() => host.panels.length === 2, 'target opened');
  const targetPanel = host.panels[1], target = await ready(targetPanel);
  targetPanel.receive({ type: 'navigated', version: target.version, requestId: target.initialNavigation.requestId, result: 'ok', position: origin });
  await until(() => host.contexts.get('vscmdr.canBack'), 'native back enabled');
  assert.equal(host.contexts.get('vscmdr.canForward'), false);
  await host.commands.get('vscmdr.back')();
  const restore = panel.webview.posted.findLast(message => message.type === 'restorePosition');
  panel.receive({ type: 'navigated', version: payload.version, requestId: restore.requestId, result: 'ok', position: origin });
  await until(() => host.contexts.get('vscmdr.canForward'), 'history replay committed');
  assert.equal(host.contexts.get('vscmdr.canBack'), false);
  assert.equal(host.contexts.get('vscmdr.canForward'), true);
  host.provider.showHome();
  assert.equal(host.contexts.get('vscmdr.documentActive'), false);
  assert.equal(host.contexts.get('vscmdr.canForward'), false);
});
