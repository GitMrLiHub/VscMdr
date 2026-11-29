const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const { createHost, projectRoot } = require('./helpers.cjs');

async function page(t, home = false, savedState) {
  const host = await createHost(t);
  host.commands.get('vscmdr.home')();
  const panel = host.panels[0];
  const html = panel.webview.html.replace('data-home="true"', 'data-home="' + home + '"');
  const { window, document } = parseHTML(html);
  window.innerWidth = 1200;
  let viewState = savedState;
  Object.defineProperty(Object.getPrototypeOf(document.getElementById('encoding')), 'value', {
    configurable: true,
    get() { return this.querySelector('option[selected]')?.value ?? this.querySelector('option')?.value ?? ''; },
    set(value) { for (const option of this.querySelectorAll('option')) { if (option.value === value) option.setAttribute('selected', ''); else option.removeAttribute('selected'); } }
  });
  const frames = [];
  const sent = [];
  let acquisitions = 0;
  const body = document.getElementById('document');
  Object.defineProperties(body, {
    scrollHeight: { get: () => 3000 },
    clientHeight: { get: () => 1000, configurable: true }
  });
  body.scrollTop = 0;
  document.getElementById('outline-pane').scrollTop = 0;
  window.HTMLElement.prototype.scrollIntoView = function() { if (this.closest('#document')) body.scrollTop = 800; };
  const timers = new Set();
  t.after(() => { for (const timer of timers) clearTimeout(timer); });
  const script = await fs.readFile(path.join(projectRoot, 'dist/webview/main.js'), 'utf8');
  const sandbox = vm.createContext({
    document, window, console, Element: window.Element, HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement, HTMLSelectElement: window.HTMLSelectElement,
    // Layout and theme mutation delivery are browser concerns; use an explicit observer stub.
    MutationObserver: class { observe() {} disconnect() {} },
    CSS: { escape: value => value.replace(/[^a-z0-9_-]/gi, character => '\\' + character) },
    requestAnimationFrame: callback => { frames.push(callback); return frames.length; },
    setTimeout: (callback, delay) => { const timer = setTimeout(callback, delay); timers.add(timer); return timer; },
    clearTimeout,
    acquireVsCodeApi() { acquisitions++; return { postMessage: value => sent.push(value), getState: () => viewState, setState: value => { viewState = JSON.parse(JSON.stringify(value)); } }; }
  });
  vm.runInContext(script, sandbox, { timeout: 2000 });
  const send = message => {
    if (message.type === 'bootstrap') message = { ...message, state: { codeWrapRevision: 1, ...message.state } };
    const event = new window.Event('message');
    event.data = { token: panel.token, ...message };
    sandbox.testEvent = event;
    vm.runInContext('window.dispatchEvent(testEvent)', sandbox, { timeout: 2000 });
  };
  return {
    window, document, body, sent, html, token: panel.token,
    get viewState() { return viewState; },
    get acquisitions() { return acquisitions; }, send,
    flush() {
      for (const callback of frames.splice(0)) {
        sandbox.testFrame = callback;
        vm.runInContext('testFrame()', sandbox, { timeout: 2000 });
      }
      const rendered = sent.findLast(message => message.type === 'rendered');
      if (rendered) send({ type: 'commitAccepted', version: rendered.version });
    }
  };
}

function payload(version = 1, title = 'Current') {
  return {
    version, path: 'C:\\docs\\source.md',
    html: '<h1 id="vscmdr-heading-chapter" data-reader-heading> ' + title + '</h1><a href="#" data-link-id="0">Go</a><button data-copy-id="0">Copy</button><span data-code-status="0"></span>',
    headings: [{ id: 'chapter', text: title, level: 1, line: 0 }],
    links: [], images: [], codeBlocks: [], tables: [],
    anchors: [{ index: 0, id: 'chapter', domId: 'vscmdr-heading-chapter', kind: 'heading', sourceLine: 0 }], imageData: {}, warnings: []
  };
}

test('reader acquires the API once and only emits indexed host actions', async t => {
  const ui = await page(t);
  assert.equal(ui.acquisitions, 1);
  const ready = ui.sent.find(message => message.type === 'ready');
  const identity = { pageId: ready.pageId, pageStartedAt: ready.pageStartedAt };
  assert.equal(identity.pageId, ui.document.body.dataset.pageId); assert(Number.isFinite(identity.pageStartedAt));
  ui.send({ type: 'render', payload: payload() });
  ui.flush();
  ui.document.querySelector('a[data-link-id]').click();
  ui.document.querySelector('button[data-copy-id]').click();
  const messages = ui.sent.filter(message => ['rendered', 'link', 'copy'].includes(message.type));
  assert.deepEqual(messages.map(message => message.type), ['rendered', 'link', 'copy']);
  for (const message of messages) {
    assert.equal(message.version, 1); assert.equal(message.token, ui.token);
    assert.equal(message.pageId, identity.pageId); assert.equal(message.pageStartedAt, identity.pageStartedAt);
  }
  assert.equal(messages[1].index, 0); assert.equal(messages[1].intentId, 1);
  assert.equal(messages[2].index, 0); assert.equal(messages[2].requestId, 1);
});

test('a stale render or stale error cannot replace a newer document version', async t => {
  const ui = await page(t);
  ui.send({ type: 'loading', version: 2, path: payload().path });
  ui.send({ type: 'render', payload: payload(2, 'New content') });
  ui.send({ type: 'render', payload: payload(1, 'Old content') });
  ui.send({ type: 'error', version: 1, message: 'Old failure', stale: true });
  ui.flush();
  assert.match(ui.body.textContent, /New content/);
  assert.doesNotMatch(ui.body.textContent, /Old content/);
  assert.doesNotMatch(ui.document.getElementById('notice').textContent, /Old failure/);
});

test('small documents report first content before or with the full commit', async t => {
  const ui = await page(t); ui.send({ type: 'render', payload: payload() }); ui.flush();
  const first = ui.sent.findIndex(message => message.type === 'firstPaint');
  const full = ui.sent.findIndex(message => message.type === 'rendered');
  assert(first >= 0 && first < full);
  assert(Number(ui.document.body.dataset.firstContentAt) > 0);
  assert(Number(ui.document.body.dataset.renderedAt) >= Number(ui.document.body.dataset.firstContentAt));
  ui.flush(); assert.equal(ui.sent.filter(message => message.type === 'firstPaint').length, 1);
});

test('copy feedback cannot erase a stale snapshot status or warning', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: payload() });
  ui.flush();
  ui.document.querySelector('button[data-copy-id]').click();
  ui.send({ type: 'loading', version: 2, path: payload().path });
  ui.send({ type: 'error', version: 2, message: 'Source was deleted', stale: true });
  ui.send({ type: 'copyResult', version: 1, kind: 'code', index: 0, requestId: 1, status: 'copied' });
  assert.match(ui.document.getElementById('state').textContent, /旧快照/);
  assert.match(ui.document.getElementById('notice').textContent, /Source was deleted/);
  assert.match(ui.document.querySelector('[data-code-status]').textContent, /已复制/);
});

test('initial loading and failure show the attempted path and a useful error body', async t => {
  const ui = await page(t);
  ui.send({ type: 'loading', version: 1, path: payload().path });
  assert.equal(ui.document.getElementById('path').textContent, payload().path);
  ui.send({ type: 'error', version: 1, message: 'Not UTF-8', stale: false });
  assert.match(ui.body.textContent, /无法|失败/);
  assert.match(ui.document.getElementById('notice').textContent, /Not UTF-8/);
});

test('an early decode error shows its path and encoding controls without a loading message', async t => {
  const ui = await page(t);
  ui.send({ type: 'error', version: 1, path: payload().path, message: 'Not UTF-8', stale: false });
  assert.equal(ui.document.getElementById('path').textContent, payload().path);
  assert.equal(ui.document.getElementById('path').disabled, false);
  assert.equal(ui.document.getElementById('encoding-state').disabled, false);
  assert.equal(ui.document.getElementById('recovery').hidden, false);
});

test('invalid raster data becomes a text placeholder when the browser rejects it', async t => {
  const ui = await page(t);
  const value = payload();
  value.html = '<img data-resource-id="0" alt="Broken picture">';
  value.imageData = { 0: 'data:image/png;base64,broken' };
  ui.send({ type: 'render', payload: value });
  ui.document.querySelector('#content img').dispatchEvent(new ui.window.Event('error'));
  assert.equal(ui.document.querySelector('#content img'), null);
  assert.match(ui.body.textContent, /图片未加载.*Broken picture/);
});

test('a jump queued before a new render cannot move the newer document', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: payload() });
  ui.flush();
  ui.send({ type: 'jump', version: 1, target: { kind: 'anchor', anchorIndex: 0 } });
  ui.send({ type: 'render', payload: payload(2) });
  ui.flush();
  assert.equal(ui.body.scrollTop, 0);
});

test('refresh preserves progress and outline titles are inserted as plain text', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: payload() });
  ui.flush();
  ui.body.scrollTop = 600;
  const updated = payload(2);
  updated.headings[0].text = '<img src=x onerror=alert(1)>';
  ui.send({ type: 'render', payload: updated });
  ui.flush();
  assert.equal(ui.body.scrollTop, 600);
  assert.equal(ui.document.querySelector('#outline img'), null);
  assert.match(ui.document.getElementById('outline').textContent, /<img src=x/);
});

test('user scrolling before the render frame cancels delayed position restoration', async t => {
  const view = await page(t);
  view.send({ type: 'render', payload: { ...payload(), position: { sequence: 1, progressRatio: 0.1, blockOffsetRatio: 0 } } });
  view.body.dispatchEvent(new view.window.Event('wheel'));
  view.body.scrollTop = 900; view.flush();
  assert.equal(view.body.scrollTop, 900);
  assert(view.sent.some(message => message.type === 'position' && message.position.progressRatio === 0.45));
});

test('a scroll that ends inside the throttle interval still saves the final position', async t => {
  const view = await page(t); view.send({ type: 'render', payload: payload() }); view.flush();
  view.body.dispatchEvent(new view.window.Event('wheel'));
  view.body.scrollTop = 100; view.body.dispatchEvent(new view.window.Event('scroll'));
  view.body.scrollTop = 500; view.body.dispatchEvent(new view.window.Event('scroll'));
  await new Promise(resolve => setTimeout(resolve, 280));
  const position = view.sent.findLast(message => message.type === 'position');
  assert.equal(position.position.progressRatio, 0.25);
});

test('inactive pages cannot overwrite the last visible reading position on blur', async t => {
  const view = await page(t); view.send({ type: 'render', payload: payload() }); view.flush(); view.sent.length = 0;
  view.send({ type: 'viewState', active: false }); view.body.scrollTop = 0;
  view.window.dispatchEvent(new view.window.Event('blur'));
  assert.equal(view.sent.filter(message => message.type === 'position').length, 0);
});

test('zero-height layout during teardown is not saved as a top-of-document position', async t => {
  const view = await page(t); view.send({ type: 'render', payload: payload() }); view.flush(); view.sent.length = 0;
  Object.defineProperty(view.body, 'clientHeight', { value: 0, configurable: true });
  view.window.dispatchEvent(new view.window.Event('blur'));
  assert.equal(view.sent.filter(message => message.type === 'position').length, 0);
});

test('home exposes open and rejects page drag-and-drop without requesting a file path', async t => {
  const ui = await page(t, true);
  assert(ui.sent.some(message => message.type === 'ready'));
  assert.equal(ui.document.getElementById('refresh'), null);
  assert.equal(ui.document.querySelector('header'), null);
  const drop = new ui.window.Event('drop', { bubbles: true, cancelable: true });
  ui.document.dispatchEvent(drop);
  assert.equal(drop.defaultPrevented, true);
  assert.equal(ui.sent.filter(message => message.type !== 'uiContext').length, 1);
  ui.document.getElementById('open').click();
  assert.equal(ui.sent.at(-1).type, 'open');
  assert.match(ui.html, /connect-src 'none'/);
  assert.doesNotMatch(ui.html, /unsafe-inline|unsafe-eval/);
});

test('clicking the outline divider preserves the saved width and cancelling a drag restores it', async t => {
  const ui = await page(t), defaults = require('../dist/core.cjs').defaults;
  ui.send({ type: 'bootstrap', state: { preferences: { ...defaults, outlineWidthPx: 360 }, preferencesRevision: 2, recent: [], closed: [] } });
  ui.flush();
  const splitter = ui.document.getElementById('splitter'); ui.sent.length = 0;
  splitter.dispatchEvent(new ui.window.Event('pointerdown')); splitter.dispatchEvent(new ui.window.Event('pointerup'));
  assert.equal(ui.sent.find(message => message.type === 'preferences').patch.outlineWidthPx, 360);
  ui.sent.length = 0; splitter.dispatchEvent(new ui.window.Event('pointerdown'));
  const move = new ui.window.Event('pointermove'); move.clientX = 420; splitter.dispatchEvent(move);
  splitter.dispatchEvent(new ui.window.Event('pointercancel')); splitter.dispatchEvent(new ui.window.Event('pointerup'));
  assert.equal(ui.sent.length, 0);
  assert.equal(ui.document.documentElement.style.getPropertyValue('--outline-width'), '360px');
});

test('image warnings arriving before staged DOM completion remain visible', async t => {
  const ui = await page(t), data = { ...payload(), html: '', fragments: ['<h1>Document</h1><img data-resource-id="0">'],
    images: [{ id: 0, href: 'missing.png' }], resourcesPending: true };
  ui.send({ type: 'render', payload: data });
  ui.send({ type: 'resource', version: 1, index: 0, error: 'Missing image' });
  ui.send({ type: 'resourcesDone', version: 1, warnings: ['图片未加载：Missing image'] });
  ui.flush(); ui.flush();
  assert.match(ui.document.getElementById('notice').textContent, /Missing image/);
});

test('clearing a search at the final async scan boundary cannot revive old matches', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: { ...payload(), html: '<p>needle</p>'.repeat(500), headings: [] } }); ui.flush();
  const query = ui.document.getElementById('query'); query.value = 'needle'; query.dispatchEvent(new ui.window.Event('input'));
  await new Promise(resolve => setTimeout(resolve, 150));
  ui.send({ type: 'viewState', active: false }); ui.flush(); await new Promise(resolve => setImmediate(resolve));
  ui.document.getElementById('find-next').click();
  assert.equal(query.value, ''); assert.equal(ui.document.getElementById('find-count').textContent, '');
});

test('critical: sidebar collapse retains width and narrow overlay does not overwrite the wide preference', async t => {
  const ui = await page(t), { defaults } = require('../dist/core.cjs');
  ui.send({ type: 'bootstrap', state: { preferences: { ...defaults, outlineWidthPx: 360 }, preferencesRevision: 1, recent: [], closed: [] } });
  ui.send({ type: 'render', payload: payload() }); ui.flush();
  ui.document.getElementById('outline-close').click();
  assert.equal(ui.document.documentElement.dataset.outline, 'false');
  assert.equal(ui.document.getElementById('outline-pane').inert, true);
  assert.equal(ui.document.documentElement.style.getPropertyValue('--outline-width'), '360px');
  ui.document.getElementById('outline-open').click();
  assert.equal(ui.document.documentElement.dataset.outline, 'true');
  const patches = ui.sent.filter(m => m.type === 'preferences').length;
  ui.window.innerWidth = 600; ui.window.dispatchEvent(new ui.window.Event('resize'));
  ui.document.getElementById('outline-open').click();
  assert.equal(ui.document.getElementById('outline-pane').getAttribute('aria-modal'), 'true');
  assert.equal(ui.body.inert, true);
  ui.document.getElementById('outline-close').click();
  assert.equal(ui.body.inert, false);
  assert.equal(ui.sent.filter(m => m.type === 'preferences').length, patches);
});

test('critical: saving a reading position does not overwrite collapsed outline state across page recreation', async t => {
  const ui = await page(t);
  const sample = { ...payload(), headings: [{id:'parent',text:'Parent',level:1,line:0},{id:'child',text:'Child',level:2,line:2}] };
  ui.send({ type: 'render', payload: structuredClone(sample) }); ui.flush();
  ui.document.getElementById('collapse-all').click();
  ui.window.dispatchEvent(new ui.window.Event('blur'));
  assert.deepEqual(ui.viewState.outline.expanded, []);
  assert(ui.viewState.position);
  const reopened = await page(t, false, ui.viewState);
  reopened.send({ type: 'render', payload: structuredClone(sample) }); reopened.flush();
  assert(reopened.document.querySelector('button[data-heading="child"]').closest('[hidden]'));
});

test('critical: Chinese composition does not navigate until committed and the native next-match action cycles once', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: { ...payload(), html: '<p>中文查找</p><p>中文查找</p>', headings: [] } }); ui.flush();
  ui.send({ type: 'ui', action: 'find' });
  const query = ui.document.getElementById('query');
  query.dispatchEvent(new ui.window.Event('compositionstart')); query.value = '中文';
  query.dispatchEvent(new ui.window.Event('input'));
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(ui.body.scrollTop, 0);
  assert.equal(ui.document.getElementById('find-count').textContent, '');
  query.dispatchEvent(new ui.window.Event('compositionend'));
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(ui.document.getElementById('find-count').textContent, '1 / 2');
  ui.send({ type: 'ui', action: 'findNext' });
  assert.equal(ui.document.getElementById('find-count').textContent, '2 / 2');
});

test('optimization: fresh streamed content appears before completion and requests one batch at a time', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: { ...payload(), html: '', stream: { fragments: 2 } } });
  assert.equal(ui.sent.findLast(m => m.type === 'renderChunkRequest').offset, 0);
  ui.send({ type: 'renderChunk', version: 1, offset: 0, fragments: ['<h1>First screen</h1>'], nextOffset: 1, done: false });
  ui.flush(); ui.flush();
  assert.match(ui.body.textContent, /First screen/);
  ui.send({ type: 'ui', action: 'find' });
  assert.equal(ui.document.getElementById('findbar').hidden, true);
  assert(ui.sent.some(m => m.type === 'firstPaint' && m.version === 1));
  assert(!ui.sent.some(m => m.type === 'rendered'));
  assert.equal(ui.sent.findLast(m => m.type === 'renderChunkRequest').offset, 1);
  ui.send({ type: 'renderChunk', version: 1, offset: 0, fragments: ['<p>Duplicate</p>'], nextOffset: 1, done: false });
  ui.flush(); assert.doesNotMatch(ui.body.textContent, /Duplicate/);
  ui.send({ type: 'renderChunk', version: 1, offset: 1, fragments: ['<p>Last screen</p>'], nextOffset: 2, done: true });
  ui.flush(); ui.flush();
  assert.match(ui.body.textContent, /Last screen/);
  assert.equal(ui.document.getElementById('findbar').hidden, false);
  assert.equal(ui.sent.filter(m => m.type === 'rendered').length, 1);
});

test('optimization: refresh staging preserves the old body and code actions when a stream is cancelled', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: payload(1, 'Old body') }); ui.flush();
  ui.send({ type: 'loading', version: 2 });
  ui.send({ type: 'render', payload: { ...payload(2), html: '', stream: { fragments: 2 } } });
  ui.send({ type: 'renderChunk', version: 2, offset: 0, fragments: ['<h1>Incomplete replacement</h1>'], nextOffset: 1, done: false });
  ui.flush(); assert.match(ui.body.textContent, /Old body/);
  assert.doesNotMatch(ui.body.textContent, /Incomplete replacement/);
  ui.document.querySelector('button[data-copy-id]').click();
  assert.equal(ui.sent.findLast(m => m.type === 'copy').version, 1);
  ui.send({ type: 'error', version: 2, message: 'Cancelled', stale: true });
  ui.send({ type: 'renderChunk', version: 2, offset: 1, fragments: ['<p>Late result</p>'], nextOffset: 2, done: true });
  ui.flush(); assert.match(ui.body.textContent, /Old body/); assert.doesNotMatch(ui.body.textContent, /Late result/);
});

test('optimization: saved reading positions suppress partial top-of-document display', async t => {
  const position = { sequence: 1, blockOffsetRatio: 0, progressRatio: 0.6 };
  const ui = await page(t, false, { position });
  ui.send({ type: 'render', payload: { ...payload(), html: '', position, stream: { fragments: 2 } } });
  ui.send({ type: 'renderChunk', version: 1, offset: 0, fragments: ['<h1>Partial top</h1>'], nextOffset: 1, done: false });
  ui.flush(); assert.doesNotMatch(ui.body.textContent, /Partial top/);
  ui.send({ type: 'renderChunk', version: 1, offset: 1, fragments: ['<p>Restored document</p>'], nextOffset: 2, done: true });
  ui.flush(); ui.flush();
  assert.match(ui.body.textContent, /Restored document/); assert.equal(ui.body.scrollTop, 1200);
});

test('optimization: a hidden outline and recent drawer build their rows only when opened', async t => {
  const ui = await page(t), { defaults } = require('../dist/core.cjs');
  ui.send({ type: 'bootstrap', state: { preferences: { ...defaults, outlineVisible: false }, preferencesRevision: 2,
    recent: [{ path: 'C:\\docs\\recent.md' }], closed: [] } });
  ui.flush();
  ui.send({ type: 'render', payload: payload() }); ui.flush();
  assert.equal(ui.document.querySelectorAll('#outline button[data-heading]').length, 0);
  assert.equal(ui.document.querySelectorAll('#recent-list .recent-row').length, 0);
  ui.document.getElementById('outline-open').click();
  assert.equal(ui.document.querySelectorAll('#outline button[data-heading]').length, 1);
  ui.send({ type: 'ui', action: 'recent' });
  assert.equal(ui.document.querySelectorAll('#recent-list .recent-row').length, 1);
});
