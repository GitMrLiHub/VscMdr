const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { reader, workbench, titlebarAction, titlebarState, closeWorkbench } = require('./cdp.cjs');
const runFile = promisify(execFile);
const project = path.resolve(__dirname, '..');
const version = require('../prototype/package.json').version;
const release = path.join(project, 'dist', 'VscMdR-' + version + '-win-x64');
const oldExe = path.join(project, 'dist/VscMdR-0.3.1-win-x64/VscMdR.exe');
const unfixedExe = path.join(project, 'dist/VscMdR-0.3.2-win-x64/VscMdR.exe');
const source = path.join(project, 'README.md');
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, 'docs/verification/audit-20261128/header'));
const results = [];
let root, profile, code, port, activePage;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label, timeout = 30000) {
  const deadline = Date.now() + timeout; let error;
  while (Date.now() < deadline) {
    try { const value = await fn(); if (value) return value; } catch (e) { error = e; }
    await delay(100);
  }
  throw new Error('Timed out: ' + label + (error ? '; ' + error.message : ''));
}
async function check(name, fn) { await fn(); results.push({ name, passed: true }); console.log('PASS ' + name); }
async function launch(exe, args = []) {
  // With no document, --code deliberately only saves the Code path. Restart
  // through the saved path so this helper actually launches the empty home.
  await runFile(exe, ['--quiet', ...(args.length ? ['--code', code] : []), '--data-dir', profile, ...args], {
    env: { ...process.env, VSCMDR_TEST_MODE: '1', VSCMDR_TEST_PORT: String(port) },
    windowsHide: true, timeout: 20000
  });
}
async function page(home = false) {
  activePage?.cdp.close(); await delay(200);
  activePage = await until(() => reader(port, home, home ? undefined : source), 'active reading page');
  if (!home) await until(() => activePage.evaluate('document.querySelector("#content h1")?.textContent === "VscMdR" && document.getElementById("state").textContent.startsWith("只读")'), 'README render');
  return activePage;
}
async function registered() {
  const entries = JSON.parse(await fs.readFile(path.join(profile, 'extensions/extensions.json'), 'utf8'));
  return entries.find(entry => entry.identifier.id === 'local-vscmdr.vscmdr-prototype');
}
async function capture(name) {
  const browser = await workbench(port);
  try { const shot = await browser.call('Page.captureScreenshot', { format: 'png' }); await fs.writeFile(path.join(evidence, name), Buffer.from(shot.data, 'base64')); }
  finally { browser.close(); }
}
async function close() {
  activePage?.cdp.close(); activePage = undefined;
  await closeWorkbench(port).catch(() => {});
  await until(async () => { try { await fetch('http://127.0.0.1:' + port + '/json/list'); return false; } catch { return true; } }, 'browser exit');
  const marker = await fs.readFile(path.join(profile, 'active.pid'), 'utf8').catch(() => '');
  if (marker) await until(() => { try { process.kill(Number(marker.split(' ')[0]), 0); return false; } catch { return true; } }, 'extension exit');
  await delay(400);
}
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
(async () => {
  await fs.access(oldExe); await fs.access(unfixedExe); await fs.access(path.join(release, 'VscMdR.exe'));
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-header-integration-'));
  profile = path.join(root, 'existing-profile'); port = 31400 + Math.floor(Math.random() * 300);
  code = process.env.VSCMDR_TEST_CODE ?? path.join((await fs.readFile(path.join(project, 'prototype/.audit/runtime-path.txt'), 'utf8')).trim(), 'Code.exe');
  await fs.mkdir(evidence, { recursive: true });
  const originalHash = hash(await fs.readFile(source));
  await check('0.3.1 reproduces the complete old page toolbar and saves a reading preference', async () => {
    await launch(oldExe, ['--open', source]); const p = await page();
    const header = await p.evaluate('document.querySelector("header")?.textContent');
    for (const text of ['VscMdr', '打开文件', '后退', '前进', '最近阅读', '恢复关闭', '设置', '只读']) assert(header.includes(text), text);
    assert.equal((await registered()).version, '0.3.1');
    await capture('before.png');
    await p.evaluate('document.getElementById("settings-open").click()'); await until(() => p.evaluate('!document.getElementById("settings").hidden'), 'old settings');
    await p.evaluate('const input=document.querySelector("[name=fontSizePx]");input.value="20";input.dispatchEvent(new Event("change",{bubbles:true}));');
    await until(() => p.evaluate('getComputedStyle(document.getElementById("document")).fontSize === "20px"'), 'saved preference');
    await close();
  });
  await check('unfixed 0.3.2 upgrade demonstrates that the old registered extension still renders its toolbar', async () => {
    await launch(unfixedExe, ['--open', source]); const p = await page();
    assert(await p.evaluate('Boolean(document.querySelector("header") && document.getElementById("settings-open"))'));
    assert.equal((await registered()).version, '0.3.1');
    await fs.access(path.join(profile, 'extensions/local-vscmdr.vscmdr-prototype-0.3.2/build.id'));
    await fs.writeFile(path.join(evidence, 'stale-registration.json'), JSON.stringify(await registered(), null, 2));
    await close();
  });
  await check('fixed upgrade registers the current extension and preserves reading preferences', async () => {
    await launch(path.join(release, 'VscMdR.exe'), ['--open', source]); const p = await page();
    assert.equal((await registered()).version, version);
    const backup = JSON.parse(await fs.readFile(path.join(profile, 'extensions/extensions.json.vscmdr-backup'), 'utf8'));
    assert.equal(backup.find(entry => entry.identifier.id === 'local-vscmdr.vscmdr-prototype').version, '0.3.1');
    await fs.writeFile(path.join(evidence, 'fixed-registration.json'), JSON.stringify(await registered(), null, 2));
    await until(() => p.evaluate('getComputedStyle(document.getElementById("document")).fontSize === "20px"'), 'preserved font');
  });
  await check('the entire old page toolbar is absent while the Markdown heading is preserved', async () => {
    const p = await page(); assert.equal(await p.evaluate('document.querySelector("header")'), null);
    for (const id of ['settings-open', 'back', 'forward', 'find', 'refresh']) assert.equal(await p.evaluate('document.getElementById(' + JSON.stringify(id) + ')'), null, id);
    assert.equal(await p.evaluate('document.querySelector("#content h1").textContent'), 'VscMdR');
    await capture('reader.png');
  });
  await check('native titlebar actions and the reading menu remain usable without a page header', async () => {
    const p = await page();
    for (const icon of ['folder-opened', 'search', 'refresh', 'gear']) assert((await titlebarState(port, icon))?.visible, icon);
    await titlebarAction(port, 'search'); await until(() => p.evaluate('!document.getElementById("findbar").hidden'), 'native find');
    await p.evaluate('document.getElementById("find-close").click()');
    await titlebarAction(port, 'gear', '阅读设置'); await until(() => p.evaluate('!document.getElementById("settings").hidden'), 'native settings');
    await p.evaluate('document.getElementById("settings-close").click()');
  });
  await check('restart keeps the header hidden on the empty reading home', async () => {
    await close(); await launch(path.join(release, 'VscMdR.exe')); const home = await page(true);
    assert.equal(await home.evaluate('document.querySelector("header")'), null); assert.equal((await titlebarState(port, 'search')).disabled, true);
    await until(() => home.evaluate('getComputedStyle(document.getElementById("document")).fontSize === "20px"'), 'home preferences applied');
    await close();
  });
  await check('a fresh data directory opens README without the old page toolbar', async () => {
    profile = path.join(root, 'fresh-profile');
    await launch(path.join(release, 'VscMdR.exe'), ['--open', source]); const p = await page();
    assert.equal(await p.evaluate('document.querySelector("header")'), null);
    assert.equal((await registered()).version, version);
  });
  await check('reading and upgrading never modify the Markdown source', async () => { assert.equal(hash(await fs.readFile(source)), originalHash); });
})().catch(error => { console.error(error); results.push({ name: 'header regression failure', passed: false, error: String(error.stack ?? error) }); process.exitCode = 1; })
.finally(async () => {
  if (profile) try { await close(); } catch (error) { console.error('Cleanup:', error.message); process.exitCode = 1; }
  await fs.mkdir(evidence, { recursive: true });
  await fs.writeFile(path.join(evidence, 'results.json'), JSON.stringify({ date: '2026-11-28', version, code, results }, null, 2) + '\n');
  if (root && path.dirname(root) === path.resolve(os.tmpdir()) && path.basename(root).startsWith('vscmdr-header-integration-')) {
    if (!process.exitCode) await fs.rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    else console.error('Failed fixture retained:', root);
  }
});
