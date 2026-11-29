// Reading experience regression checks in an isolated VS Code profile.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createServer } = require('node:net');
const { reader, workbench, titlebarAction, closeWorkbench } = require('./cdp.cjs');
const run = promisify(execFile), project = path.resolve(__dirname, '..');
const version = require('../prototype/package.json').version;
const exe = process.env.VSCMDR_TEST_EXE ?? path.join(project, 'dist', `VscMdR-${version}-win-x64`, 'VscMdR.exe');
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, 'docs/verification/audit-20261129/experience'));
const checks = [];
let root, port, page, browser, testedVersion = version;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label, timeout = 15000) {
  const deadline = Date.now() + timeout; let error;
  while (Date.now() < deadline) { try { if (await fn()) return; } catch (e) { error = e; } await delay(60); }
  throw Error(label + (error ? ': ' + error.message : ''));
}
const evaluate = expression => page.evaluate(expression);
async function key(key, code, virtualKey, modifiers = 0) {
  for (const type of ['keyDown', 'keyUp']) await browser.call('Input.dispatchKeyEvent', { type, key, code, windowsVirtualKeyCode: virtualKey, modifiers, ...(type === 'keyDown' && key === 'Enter' ? { text: '\r' } : {}) });
}
async function check(name, fn) {
  try { await fn(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, error: error.stack }); console.error('FAIL ' + name + ': ' + error.message); }
}
async function closeLayers() {
  await evaluate('window.getSelection().removeAllRanges();for(const id of ["image-close","table-close","settings-close","find-close"])document.getElementById(id).click()');
}
async function main() {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-experience-'));
  const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  await fs.mkdir(evidence, { recursive: true });
  const code = process.env.VSCMDR_TEST_CODE ?? path.join((await fs.readFile(path.join(project, 'prototype/.audit/runtime-path.txt'), 'utf8')).trim(), 'Code.exe');
  const env = { ...process.env, VSCMDR_TEST_MODE: '1', VSCMDR_TEST_ROOT: root, VSCMDR_TEST_PORT: String(port) };
  testedVersion = (await run(exe, ['--quiet', '--version'], { windowsHide: true, timeout: 10000 })).stdout.trim();
  const file = path.join(root, 'experience.md');
  const source = '# Reading experience\n\nSelectable paragraph for image controls.\n\n![Local image](image.png)\n\n```text\nlong code ' + 'text '.repeat(100) + '\n```\n\n| Left | Right |\n|---|---|\n| alpha | beta |\n\n## Chapter Two\n\n' + 'A paragraph used to verify scrolling and search.\n\n'.repeat(80) + '## Chapter Three\n\nEnd.\n';
  await fs.writeFile(file, source);
  await fs.writeFile(path.join(root, 'image.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0rUAAAAASUVORK5CYII=', 'base64'));
  await run(exe, ['--quiet', '--code', code, '--open', file], { env, windowsHide: true, timeout: 30000 });
  await until(async () => { try { page = await reader(port, false, file, 500); return true; } catch { return false; } }, 'reader window');
  browser = await workbench(port);
  await browser.call('Page.bringToFront');
  await browser.call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await until(() => evaluate('document.body.dataset.contentReady === "true" && !document.querySelector("[data-image-open]")?.disabled'), 'ready image');

  await check('the opened document can be paged with the keyboard immediately', async () => {
    await key('PageDown', 'PageDown', 34);
    await until(() => evaluate('document.getElementById("document").scrollTop > 100'), 'PageDown did not move the reading view', 2000);
  });
  await check('keyboard activation opens an image after earlier pointer interaction', async () => {
    await closeLayers();
    await evaluate('document.dispatchEvent(new PointerEvent("pointerdown",{clientX:200,clientY:100,bubbles:true}));document.querySelector("[data-image-open]").focus()');
    await key('Enter', 'Enter', 13);
    await until(() => evaluate('!document.getElementById("image-panel").hidden'), 'image keyboard control did not open', 1500);
    await key('Escape', 'Escape', 27);
    assert.equal(await evaluate('document.getElementById("reading-surface").inert'), false);
  });
  await check('the explicit image button works with selected document text', async () => {
    await closeLayers();
    await evaluate('(()=>{const selection=window.getSelection(),range=document.createRange();range.selectNodeContents(document.querySelector("#content p"));selection.addRange(range);document.querySelector("[data-image-open]").click()})()');
    assert.equal(await evaluate('document.getElementById("image-panel").hidden'), false);
  });
  await check('the narrowest outline keeps all action buttons within its bounds', async () => {
    await closeLayers(); await titlebarAction(port, 'gear', '阅读设置');
    await evaluate('(()=>{const input=document.querySelector("[name=outlineWidthPx]");input.value="160";input.dispatchEvent(new Event("change",{bubbles:true}))})()');
    await until(() => evaluate('document.documentElement.style.getPropertyValue("--outline-width") === "160px"'), 'outline width');
    await closeLayers();
    const overflow = await evaluate('(()=>{const edge=document.getElementById("outline-pane").getBoundingClientRect().right;return [...document.querySelectorAll(".outline-actions button")].some(button=>button.getBoundingClientRect().right>edge)})()');
    assert.equal(overflow, false);
  });
  await check('expanded table contains focus and returns the original node on Escape', async () => {
    await closeLayers(); await evaluate('document.querySelector("[data-table-open]").click()');
    for (let i = 0; i < 6; i++) await key('Tab', 'Tab', 9);
    assert.equal(await evaluate('document.getElementById("table-panel").contains(document.activeElement)'), true);
    await key('Escape', 'Escape', 27);
    assert.equal(await evaluate('document.querySelectorAll("#content table").length'), 1);
    assert.equal(await evaluate('document.querySelectorAll(".table-placeholder").length'), 0);
  });
  await check('a visible search is recalculated after an external content refresh', async () => {
    await closeLayers(); await titlebarAction(port, 'search');
    await evaluate('(()=>{const input=document.getElementById("query");input.value="paragraph";input.dispatchEvent(new Event("input",{bubbles:true}))})()');
    await until(() => evaluate('document.getElementById("find-count").textContent === "1 / 81"'), 'initial search');
    await fs.writeFile(file, source + '\nAnother paragraph.\n');
    await until(() => evaluate('document.body.dataset.contentReady === "true" && document.getElementById("find-count").textContent === "1 / 82"'), 'refreshed search');
    assert.equal(await evaluate('document.getElementById("query").value'), 'paragraph');
  });
  await check('settings reject an out-of-range number in the form without a host notification', async () => {
    await closeLayers(); await titlebarAction(port, 'gear', '阅读设置');
    await evaluate('(()=>{const input=document.querySelector("[name=fontSizePx]");input.value="100";input.dispatchEvent(new Event("change",{bubbles:true}))})()');
    await delay(250);
    assert.equal(await evaluate('document.querySelector("[name=fontSizePx]").value'), '16');
    assert.equal(await browser.evaluate('Boolean(document.querySelector(".notifications-toasts .notification-list-item"))'), false);
  });
  await closeLayers();
  await browser.call('Emulation.setDeviceMetricsOverride', { width: 620, height: 800, deviceScaleFactor: 1, mobile: false });
  await check('a narrow outline closes with Escape and restores reading focus', async () => {
    await until(() => evaluate('innerWidth <= 700'), 'narrow width');
    await evaluate('document.getElementById("outline-open").click()');
    await key('Escape', 'Escape', 27);
    assert.equal(await evaluate('document.documentElement.dataset.outlineOpen'), 'false');
    assert.equal(await evaluate('document.getElementById("document").inert'), false);
  });
  await check('the native launcher and reader open a Unicode file beyond MAX_PATH', async () => {
    const folder = path.join(root, ...Array.from({ length: 4 }, (_, index) => index + '-' + 'long directory '.repeat(5)));
    const longFile = path.join(folder, '中文长路径.markdown'); assert(longFile.length > 260);
    await fs.mkdir(folder, { recursive: true }); await fs.writeFile(longFile, '# Long path\n\n完整读取中文及空格路径。\n');
    await run(exe, ['--quiet', '--open', longFile], { env, windowsHide: true, timeout: 30000 });
    page.cdp.close();
    await until(async () => { try { page = await reader(port, false, longFile, 500); return true; } catch { return false; } }, 'long path reader');
    await until(() => evaluate('document.body.dataset.contentReady === "true" && document.querySelector("#content h1")?.textContent === "Long path"'), 'long path commit');
    assert.equal(await fs.readFile(longFile, 'utf8'), '# Long path\n\n完整读取中文及空格路径。\n');
  });
  const screenshot = await browser.call('Page.captureScreenshot', { format: 'png' });
  await fs.writeFile(path.join(evidence, 'reader.png'), Buffer.from(screenshot.data, 'base64'));
  assert.equal(await fs.readFile(file, 'utf8'), source + '\nAnother paragraph.\n');
}
main().catch(error => { checks.push({ name: 'test setup or teardown', passed: false, error: error.stack }); console.error(error); }).finally(async () => {
  page?.cdp.close(); browser?.close(); if (port) await closeWorkbench(port).catch(() => {});
  const failed = checks.filter(check => !check.passed).length;
  await fs.mkdir(evidence, { recursive: true });
  await fs.writeFile(path.join(evidence, 'results.json'), JSON.stringify({ version: testedVersion, executable: exe, checks, passed: checks.length - failed, failed }, null, 2));
  if (root) {
    const absolute = path.resolve(root);
    assert.equal(path.dirname(absolute), path.resolve(os.tmpdir())); assert(path.basename(absolute).startsWith('vscmdr-experience-'));
    await fs.rm(absolute, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  process.exitCode = failed ? 1 : 0;
});
