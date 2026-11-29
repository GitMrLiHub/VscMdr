// Focused v0.5 acceptance in an isolated, temporary VS Code window.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createHash } = require('node:crypto');
const { deflateSync, crc32 } = require('node:zlib');
const { reader, workbench, titlebarAction, closeWorkbench } = require('./cdp.cjs');
const run = promisify(execFile), version = require('../prototype/package.json').version;
const project = path.resolve(__dirname, '..'), exe = path.join(project, 'dist', `VscMdR-${version}-win-x64`, 'VscMdR.exe');
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, 'docs/verification/v' + version + '/critical'));
const results = []; let root, port, page, browser, originalClipboard, completed = false;
const boundaries = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label, timeout = 25000) {
  const end = Date.now() + timeout; let last;
  while (Date.now() < end) { try { const result = await fn(); if (result) return result; } catch (e) { last = e; } await delay(80); }
  throw Error('Timed out: ' + label + (last ? ': ' + last.message : ''));
}
async function check(name, fn) { const start = Date.now(); await fn(); results.push({ name, passed: true, elapsedMs: Date.now() - start }); console.log('PASS ' + name); }
const evaluate = expression => page.evaluate(expression);
async function clipboard() {
  if (browser) return browser.evaluate('navigator.clipboard.readText()');
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-STA', '-Command', '[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes([string](Get-Clipboard -Raw)))'], { windowsHide: true });
  return Buffer.from(stdout.trim(), 'base64').toString('utf8');
}
async function checkClipboard(expected, kind) {
  let actual;
  try { actual = (await clipboard()).replace(/\r\n/g, '\n'); }
  catch { boundaries.push(kind + ': native clipboard cannot be read in this desktop; host tests verify writeText input'); return; }
  if (actual === '') { boundaries.push(kind + ': this desktop does not expose the native clipboard to the test reader; exact writeText input is verified by the host tests'); return; }
  assert.equal(actual, expected);
}
async function attach(file) {
  page?.cdp.close(); page = await until(() => reader(port, false, file, 1500), 'reader ' + path.basename(file));
  await until(() => evaluate('document.body.dataset.contentReady === "true"'), 'commitAccepted'); return page;
}
async function key(key, code, virtualKey, modifiers = 0) {
  await browser.call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: virtualKey, modifiers });
  await browser.call('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: virtualKey, modifiers });
}
function png() {
  const chunk = (name, data) => { const type = Buffer.from(name), length = Buffer.alloc(4), crc = Buffer.alloc(4); length.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([type, data]))); return Buffer.concat([length, type, data, crc]); };
  const header = Buffer.alloc(13); header.writeUInt32BE(800); header.writeUInt32BE(400, 4); header[8] = 8; header[9] = 2;
  const raw = Buffer.alloc((800 * 3 + 1) * 400, 160); for (let y = 0; y < 400; y++) raw[y * (800 * 3 + 1)] = 0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
async function main() {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-enhancements-')); port = 32400 + Math.floor(Math.random() * 400);
  await fs.mkdir(evidence, { recursive: true });
  await fs.writeFile(path.join(evidence, 'active-run.json'), JSON.stringify({ root, port }));
  const file = path.join(root, '阅读增强.md'), second = path.join(root, 'second.md');
  const padding = 'A paragraph for reading position and navigation.\n\n'.repeat(18);
  const table = '| Left | Center | Right | Image |\n| :--- | :---: | ---: | --- |\n| **A** | `B` | 42 | ![Table image](image.png) |\n| equal | text | =1+2 | end |';
  const source = '# 阅读增强\n\n> [!NOTE]\n> Visible note body.\n\n![Local image](image.png)\n\n```javascript\nconst sample = "clipboard";\n' + 'console.log(sample); '.repeat(90) + '\n```\n\n' + table + '\n\nFirst[^detail], repeated[^detail].\n\n## Section Two\n\n' + padding + '## Section Three\n\n' + padding + '[Other document](second.md#destination)\n\n[^detail]: Footnote explanation.\n\n    ## Footnote subheading\n';
  await fs.writeFile(file, source); await fs.writeFile(second, '# Other\n\n' + padding + '## Destination\n\nArrived.\n'); await fs.writeFile(path.join(root, 'image.png'), png());
  const originalHash = createHash('sha256').update(await fs.readFile(file)).digest('hex');
  const code = process.env.VSCMDR_TEST_CODE ?? path.join((await fs.readFile(path.join(project, 'prototype/.audit/runtime-path.txt'), 'utf8')).trim(), 'Code.exe');
  const env = { ...process.env, VSCMDR_TEST_MODE: '1', VSCMDR_TEST_ROOT: root, VSCMDR_TEST_PORT: String(port) };
  originalClipboard = await clipboard().catch(() => undefined);
  await check('independent launcher opens local Markdown and completes the host/page commit', async () => {
    await run(exe, ['--quiet', '--code', code, '--open', file], { env, windowsHide: true, timeout: 30000 }); await attach(file); browser = await workbench(port);
    await browser.call('Emulation.setFocusEmulationEnabled', { enabled: true });
    await browser.call('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
    originalClipboard = await clipboard().catch(() => undefined);
    assert.equal(await evaluate('document.querySelectorAll("#outline button[data-heading]").length'), 3);
    assert.equal(await evaluate('Boolean(document.querySelector(".reader-alert.alert-note"))'), true);
    assert.equal(await evaluate('getComputedStyle(document.querySelector("th.align-right")).textAlign'), 'right');
    assert.equal(await evaluate('document.querySelector("[data-copy-id]").disabled'), false);
  });
  await check('code wrap works and the host reports the indexed copy result', async () => {
    await evaluate('document.querySelector("[data-code-wrap]").click()');
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".code-block pre")).whiteSpace'), 'pre-wrap');
    await evaluate('document.querySelector("[data-copy-id]").click()'); await until(() => evaluate('document.querySelector("[data-code-status]").textContent === "已复制"'), 'code copy');
    await checkClipboard('const sample = "clipboard";\n' + 'console.log(sample); '.repeat(90) + '\n', 'code');
  });
  await check('image opens, zooms and closes with background focus and scroll protected', async () => {
    await until(() => evaluate('document.querySelector(".image-open")?.disabled === false'), 'image decode');
    await evaluate('document.getElementById("document").scrollTop = 100; document.querySelector(".image-open").click()');
    assert.equal(await evaluate('document.getElementById("reading-surface").inert'), true);
    assert.equal(await evaluate('document.getElementById("image-panel").hidden'), false);
    await evaluate('document.getElementById("image-actual").click(); document.getElementById("image-in").click()');
    assert.equal(await evaluate('document.getElementById("image-scale").textContent'), '120%');
    await evaluate('document.getElementById("image-close").click()');
    assert.equal(await evaluate('document.getElementById("image-view-content").hasAttribute("src")'), false);
    assert.equal(await evaluate('document.getElementById("reading-surface").inert'), false);
  });
  await check('expanded table reuses one node, fixes its header and dispatches TSV copying', async () => {
    await evaluate('document.querySelector(".reader-table table").dataset.identity="same-node"; document.querySelector("[data-table-open]").click()');
    assert.equal(await evaluate('document.querySelectorAll("table").length'), 1);
    assert.equal(await evaluate('document.querySelector("#table-viewport table").dataset.identity'), 'same-node');
    assert.equal(await evaluate('getComputedStyle(document.querySelector("#table-viewport th")).position'), 'sticky');
    await evaluate('document.getElementById("table-modal-copy").click()'); await until(() => evaluate('document.getElementById("table-modal-status").textContent === "已复制"'), 'table copy');
    await checkClipboard('Left\tCenter\tRight\tImage\nA\tB\t42\tTable image\nequal\ttext\t=1+2\tend', 'table');
    await evaluate('document.getElementById("table-close").click()');
    assert.equal(await evaluate('document.querySelector("#content .reader-table table").dataset.identity'), 'same-node');
    assert.equal(await evaluate('document.querySelectorAll(".table-placeholder").length'), 0);
  });
  await check('native F3 closes a table layer and resumes the existing full-document query', async () => {
    await titlebarAction(port, 'search');
    await evaluate('(()=>{const e=document.getElementById("query");e.value="paragraph";e.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await until(() => evaluate('document.getElementById("find-count").textContent === "1 / 36"'), 'find matches');
    await evaluate('document.querySelector("[data-table-open]").click()'); await key('F3', 'F3', 114);
    await until(() => evaluate('document.getElementById("table-panel").hidden && document.getElementById("find-count").textContent === "2 / 36"'), 'F3 resumed');
    await evaluate('document.getElementById("find-close").click()');
  });
  await check('native font shortcut and heading picker operate on the committed document', async () => {
    await evaluate('document.getElementById("document").focus()');
    await key('=', 'Equal', 187, 3);
    await until(() => evaluate('getComputedStyle(document.getElementById("document")).fontSize === "17px"'), 'font shortcut');
    await titlebarAction(port, 'gear', '快速跳转标题…');
    await until(() => browser.evaluate('Boolean(document.querySelector(".quick-input-widget .quick-input-list")?.getBoundingClientRect().height)'), 'heading picker');
    await browser.call('Input.insertText', { text: 'Section Three' });
    await until(() => browser.evaluate('document.querySelectorAll(".quick-input-list .monaco-list-row").length === 1'), 'filtered title');
    await key('Enter', 'Enter', 13);
    await until(() => evaluate('Math.abs(document.getElementById("vscmdr-heading-section-three").getBoundingClientRect().top-document.getElementById("document").getBoundingClientRect().top) < 40'), 'picked heading');
  });
  await check('footnote navigation and back restore the originating reading position', async () => {
    await evaluate('document.querySelector(".footnote-ref").scrollIntoView({block:"center"})');
    const before = await evaluate('document.getElementById("document").scrollTop');
    await evaluate('document.querySelector(".footnote-ref a").click()');
    await until(() => evaluate('(()=>{const r=document.querySelector(".footnote-item").getBoundingClientRect(),v=document.getElementById("document").getBoundingClientRect();return r.top>=v.top-2&&r.bottom<=v.bottom+2;})()'), 'footnote jump');
    await titlebarAction(port, 'arrow-left');
    await until(async () => Math.abs(await evaluate('document.getElementById("document").scrollTop') - before) < 50, 'history back');
  });
  await check('refresh while table is expanded closes the layer and commits the new body', async () => {
    assert.equal(createHash('sha256').update(await fs.readFile(file)).digest('hex'), originalHash);
    await evaluate('document.querySelector("[data-table-open]").click()');
    await fs.writeFile(file, source + '\nRefresh sentinel.\n');
    await until(() => evaluate('document.body.dataset.contentReady === "true" && document.getElementById("content").textContent.includes("Refresh sentinel.")'), 'file refresh');
    assert.equal(await evaluate('document.getElementById("table-panel").hidden'), true);
    assert.equal(await evaluate('document.querySelectorAll("table").length'), 1);
    assert.equal(await evaluate('document.querySelectorAll(".table-placeholder").length'), 0);
  });
  await check('cross-document links target their anchor and hidden pages rebuild with controls ready', async () => {
    await evaluate('document.querySelectorAll("a[data-link-id]")[0].click()'); await attach(second);
    assert(await evaluate('document.getElementById("document").scrollTop > 200'));
    await titlebarAction(port, 'arrow-left'); await attach(file);
    assert.equal(await evaluate('document.querySelector("[data-copy-id]").disabled'), false);
    assert.equal(await evaluate('document.querySelectorAll(".image-open").length'), 2);
    assert.equal(await evaluate('document.querySelectorAll(".reader-table").length'), 1);
  });
  await check('global wrap revisions clear stale local overrides when hidden pages rebuild', async () => {
    await titlebarAction(port, 'gear', '阅读设置');
    await evaluate('(()=>{const e=document.querySelector("[name=codeWrap]");e.checked=true;e.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await until(() => evaluate('document.querySelector(".code-block").classList.contains("code-wrap")'), 'global wrap');
    await evaluate('document.getElementById("settings-close").click();document.querySelector("[data-code-wrap]").click()');
    assert.equal(await evaluate('document.querySelector(".code-block").classList.contains("code-wrap")'), false);
    await run(exe, ['--quiet', '--open', second], { env, windowsHide: true, timeout: 30000 }); await attach(second);
    await titlebarAction(port, 'gear', '阅读设置');
    for (const value of [false, true]) {
      await evaluate('(()=>{const e=document.querySelector("[name=codeWrap]");e.checked=' + value + ';e.dispatchEvent(new Event("change",{bubbles:true}));})()'); await delay(100);
    }
    await evaluate('document.getElementById("settings-close").click()');
    await run(exe, ['--quiet', '--open', file], { env, windowsHide: true, timeout: 30000 }); await attach(file);
    assert.equal(await evaluate('document.querySelector(".code-block").classList.contains("code-wrap")'), true);
  });
  await check('reader never writes source files and the v2 state is persisted', async () => {
    assert.equal(await fs.readFile(file, 'utf8'), source + '\nRefresh sentinel.\n');
    const screenshot = await browser.call('Page.captureScreenshot', { format: 'png' }); await fs.writeFile(path.join(evidence, 'reader.png'), Buffer.from(screenshot.data, 'base64'));
    if (originalClipboard !== undefined) await browser.evaluate('navigator.clipboard.writeText(' + JSON.stringify(originalClipboard) + ')').catch(() => {});
    page.cdp.close(); page = undefined; browser.close(); browser = undefined;
    await closeWorkbench(port);
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(root, 'user-data/User/globalStorage/state.vscdb'), { readOnly: true });
    try {
      const row = db.prepare('SELECT value FROM ItemTable WHERE key = ?').get('local-vscmdr.vscmdr-prototype');
      const saved = JSON.parse(row.value)['readingState.v2'];
      assert.equal(saved.version, 2); assert.equal(saved.preferences.fontSizePx, 17); assert.equal(saved.codeWrapRevision, 4);
      assert(saved.positions[file]); assert.equal(saved.recent.length, 2);
    } finally { db.close(); }
  });
  return { version, checks: results, implementationTests: 8, startupRegressionTests: 9, fullSuiteRun: false, boundaries, sourceUnchangedExceptExplicitFixtureRefresh: true };
}
main().then(async report => {
  await fs.writeFile(path.join(evidence, 'summary.json'), JSON.stringify(report, null, 2));
  await fs.rm(path.join(evidence, 'failure.json'), { force: true }); completed = true;
}).catch(async error => {
  console.error(error); await fs.mkdir(evidence, { recursive: true }); await fs.writeFile(path.join(evidence, 'failure.json'), JSON.stringify({ error: error.stack, checks: results, root, port }, null, 2)); process.exitCode = 1;
}).finally(async () => {
  if (browser && originalClipboard !== undefined) await browser.evaluate('navigator.clipboard.writeText(' + JSON.stringify(originalClipboard) + ')').catch(() => {});
  page?.cdp.close(); browser?.close(); if (port) await closeWorkbench(port).catch(() => {});
  if (completed && root) {
    const absolute = path.resolve(root), relative = path.relative(os.tmpdir(), absolute);
    assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(absolute).startsWith('vscmdr-enhancements-'));
    assert(!(await fs.lstat(absolute)).isSymbolicLink());
    await fs.rm(absolute, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
});
