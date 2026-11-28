const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const { createHost, projectRoot } = require('./helpers.cjs');

async function page(t, home = false) {
  const host = await createHost(t);
  host.commands.get('vscmdr.home')();
  const panel = host.panels[0];
  const html = panel.webview.html.replace('data-home="true"', 'data-home="' + home + '"');
  const { window, document } = parseHTML(html);
  const frames = [];
  const sent = [];
  let acquisitions = 0;
  const body = document.getElementById('document');
  Object.defineProperties(body, {
    scrollHeight: { get: () => 3000 },
    clientHeight: { get: () => 1000 }
  });
  body.scrollTop = 0;
  window.HTMLElement.prototype.scrollIntoView = function() { body.scrollTop = 800; };
  const timers = new Set();
  t.after(() => { for (const timer of timers) clearTimeout(timer); });
  const script = await fs.readFile(path.join(projectRoot, 'dist/webview/main.js'), 'utf8');
  vm.runInNewContext(script, {
    document, window, console, Element: window.Element, HTMLElement: window.HTMLElement,
    // Layout and theme mutation delivery are browser concerns; use an explicit observer stub.
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: callback => { frames.push(callback); return frames.length; },
    setTimeout: (callback, delay) => { const timer = setTimeout(callback, delay); timers.add(timer); return timer; },
    clearTimeout,
    acquireVsCodeApi() { acquisitions++; return { postMessage: value => sent.push(value) }; }
  });
  const send = message => {
    const event = new window.Event('message');
    event.data = { token: panel.token, ...message };
    window.dispatchEvent(event);
  };
  return {
    window, document, body, sent, html, token: panel.token,
    get acquisitions() { return acquisitions; }, send,
    flush() { for (const callback of frames.splice(0)) callback(); }
  };
}

function payload(version = 1, title = 'Current') {
  return {
    version, path: 'C:\\docs\\source.md',
    html: '<h1 id="vscmdr-heading-chapter" data-reader-heading> ' + title + '</h1><a href="#" data-link-id="0">Go</a><button data-copy-id="0">Copy</button>',
    headings: [{ id: 'chapter', text: title, level: 1, line: 0 }],
    links: ['#chapter'], images: [], codeBlocks: ['const value = 1;\n'], imageData: {}, warnings: []
  };
}

test('reader acquires the API once and only emits indexed host actions', async t => {
  const ui = await page(t);
  assert.equal(ui.acquisitions, 1);
  assert.equal(ui.sent[0].type, 'ready');
  ui.send({ type: 'render', payload: payload() });
  ui.flush();
  ui.document.querySelector('a[data-link-id]').click();
  ui.document.querySelector('button[data-copy-id]').click();
  assert.deepEqual(JSON.parse(JSON.stringify(ui.sent.slice(1))), [
    { type: 'rendered', version: 1, token: ui.token },
    { type: 'link', version: 1, index: 0, token: ui.token },
    { type: 'copy', version: 1, index: 0, token: ui.token }
  ]);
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

test('copy feedback cannot erase a stale snapshot status or warning', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: payload() });
  ui.send({ type: 'loading', version: 2, path: payload().path });
  ui.send({ type: 'error', version: 2, message: 'Source was deleted', stale: true });
  ui.send({ type: 'copied', version: 1 });
  assert.match(ui.document.getElementById('state').textContent, /旧快照/);
  assert.match(ui.document.getElementById('notice').textContent, /Source was deleted/);
  assert.match(ui.document.getElementById('copy-state').textContent, /已复制/);
});

test('initial loading and failure show the attempted path and a useful error body', async t => {
  const ui = await page(t);
  ui.send({ type: 'loading', version: 1, path: payload().path });
  assert.equal(ui.document.getElementById('path').textContent, payload().path);
  ui.send({ type: 'error', version: 1, message: 'Not UTF-8', stale: false });
  assert.match(ui.body.textContent, /无法|失败/);
  assert.match(ui.document.getElementById('notice').textContent, /Not UTF-8/);
});

test('invalid raster data becomes a text placeholder when the browser rejects it', async t => {
  const ui = await page(t);
  const value = payload();
  value.html = '<img data-resource-id="0" alt="Broken picture">';
  value.imageData = { 0: 'data:image/png;base64,broken' };
  ui.send({ type: 'render', payload: value });
  ui.document.querySelector('img').dispatchEvent(new ui.window.Event('error'));
  assert.equal(ui.document.querySelector('img'), null);
  assert.match(ui.body.textContent, /图片未加载.*Broken picture/);
});

test('a jump queued before a new render cannot move the newer document', async t => {
  const ui = await page(t);
  ui.send({ type: 'render', payload: payload() });
  ui.flush();
  ui.send({ type: 'jump', version: 1, id: 'chapter' });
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

test('home exposes open and rejects page drag-and-drop without requesting a file path', async t => {
  const ui = await page(t, true);
  assert.equal(ui.sent.length, 0);
  assert.equal(ui.document.getElementById('refresh').hidden, true);
  const drop = new ui.window.Event('drop', { bubbles: true, cancelable: true });
  ui.document.dispatchEvent(drop);
  assert.equal(drop.defaultPrevented, true);
  assert.equal(ui.sent.length, 0);
  ui.document.getElementById('open').click();
  assert.equal(ui.sent[0].type, 'open');
  assert.match(ui.html, /connect-src 'none'/);
  assert.doesNotMatch(ui.html, /unsafe-inline|unsafe-eval/);
});
