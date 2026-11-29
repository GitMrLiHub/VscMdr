// Rename acceptance: reuse a previous release's isolated profile, never user data.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createServer } = require('node:net');
const { reader, workbench, titlebarAction, titlebarState, closeWorkbench } = require('./cdp.cjs');
const project = path.resolve(__dirname, '..'), version = require('../prototype/package.json').version;
const executable = path.join(project, 'dist/VscMdR-' + version + '-win-x64/VscMdR.exe');
const legacy = process.env.VSCMDR_RENAME_LEGACY_EXE ?? path.join(project, 'dist/VscMdr-0.4.1-win-x64/VscMdr.exe');
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, 'docs/verification/v' + version + '/rename'));
const results = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let root, profile, port, env, page, browser, opened = false;
async function until(fn, label, timeout = 30000) {
  const deadline = Date.now() + timeout; let error;
  while (Date.now() < deadline) {
    try { const value = await fn(); if (value) return value; } catch (e) { error = e; }
    await delay(40);
  }
  throw new Error('Timed out: ' + label + '; ' + error);
}
async function check(name, run) { await run(); results.push({ name, passed: true }); console.log('PASS ' + name); }
async function launch(exe, file, code) {
  await new Promise((resolve, reject) => {
    const child = spawn(exe, ['--quiet', '--data-dir', profile, ...(code ? ['--code', code] : []), '--open', file],
      { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    const timer = setTimeout(() => { child.kill(); reject(new Error('Launcher timeout')); }, 30000);
    let errors = ''; child.stderr.on('data', data => { errors += data; });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', status => { clearTimeout(timer); status === 0 ? resolve() : reject(new Error('Launcher ' + status + ': ' + errors)); });
  });
  opened = true;
  browser = await until(() => workbench(port), 'workbench'); await browser.call('Page.bringToFront');
  page = await until(() => reader(port, false, file, 500), 'reader');
  await until(() => page.evaluate('document.getElementById("state").textContent === "只读"'), 'readonly body');
}
async function close() {
  page?.cdp.close(); page = undefined; browser?.close(); browser = undefined;
  if (!opened) return;
  await closeWorkbench(port); opened = false;
  const marker = await fs.readFile(path.join(profile, 'active.pid'), 'utf8').catch(() => '');
  if (marker) {
    const pid = Number(marker.split(' ')[0]);
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'extension exit');
  }
}
async function main() {
  await fs.access(executable); await fs.access(legacy);
  await fs.mkdir(evidence, { recursive: true });
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-rename-')); profile = path.join(root, 'profile');
  const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  env = { ...process.env, VSCMDR_TEST_MODE: '1', VSCMDR_TEST_ROOT: profile, VSCMDR_TEST_PORT: String(port) };
  const code = process.env.VSCMDR_TEST_CODE ?? path.join((await fs.readFile(path.join(project, 'prototype/.audit/runtime-path.txt'), 'utf8')).trim(), 'Code.exe');
  const file = path.join(root, 'reading.md'); await fs.writeFile(file, '# Reading document\n\n' + 'A paragraph for position preservation.\n\n'.repeat(100));
  const hash = createHash('sha256').update(await fs.readFile(file)).digest('hex');
  const report = { product: 'VscMdR', version, date: '2026-11-29', scope: 'rename-critical-only', results };
  try {
    await check('the previous release saves reading preferences in its existing profile', async () => {
      await launch(legacy, file, code);
      await page.evaluate('window.dispatchEvent(new MessageEvent("message",{data:{type:"ui",action:"settings",token:document.body.dataset.token,pageId:document.body.dataset.pageId}}))');
      await until(() => page.evaluate('!document.getElementById("settings").hidden'), 'legacy reading settings');
      await page.evaluate('(()=>{const e=document.querySelector("[name=fontSizePx]");e.value="21";e.dispatchEvent(new Event("change",{bubbles:true}));})()');
      await until(() => page.evaluate('document.documentElement.style.getPropertyValue("--reader-size")==="21px"'), 'saved preference');
      await close();
      const settings = JSON.parse(await fs.readFile(path.join(profile, 'user-data/User/settings.json'), 'utf8'));
      assert.equal(settings['window.title'], '${activeEditorShort}${separator}VscMdr');
    });
    await check('the renamed executable reuses old preferences and migrates only the managed title', async () => {
      await launch(executable, file);
      assert.equal(await page.evaluate('document.documentElement.style.getPropertyValue("--reader-size")'), '21px');
      assert.equal(await page.evaluate('document.querySelector("#content h1").textContent'), 'Reading document');
      await until(() => browser.evaluate('document.title.includes("VscMdR") && !document.title.includes("VscMdr")'), 'renamed window caption');
      const settings = JSON.parse(await fs.readFile(path.join(profile, 'user-data/User/settings.json'), 'utf8'));
      assert.equal(settings['window.title'], '${activeEditorShort}${separator}VscMdR');
      const cached = await fs.readdir(path.join(profile, 'user-data/CachedProfilesData/__default__profile__'));
      report.cacheBackups = cached.filter(name => name.startsWith('extensions.user.') && name.endsWith('.cache.vscmdr-backup'));
      assert(report.cacheBackups.length > 0, 'old extension scan cache was not backed up');
    });
    await check('the page and native reading menu show the new product name', async () => {
      assert.equal(await page.evaluate('document.title'), 'VscMdR');
      assert.match((await titlebarState(port, 'gear')).label, /VscMdR/);
      await titlebarAction(port, 'gear', '阅读设置');
      await until(() => page.evaluate('!document.getElementById("settings").hidden'), 'renamed native settings menu');
      const screenshot = await browser.call('Page.captureScreenshot', { format: 'png' });
      await fs.writeFile(path.join(evidence, 'reader.png'), Buffer.from(screenshot.data, 'base64'));
    });
    await check('source document bytes are unchanged after the upgrade', async () => {
      assert.equal(createHash('sha256').update(await fs.readFile(file)).digest('hex'), hash);
    });
  } catch (error) {
    report.error = error.stack ?? String(error);
    report.windowTitle = await browser?.evaluate('document.title').catch(() => undefined);
    report.pageTitle = await page?.evaluate('document.title').catch(() => undefined);
    report.pageScripts = await page?.evaluate('[...document.scripts].map(script=>script.src)').catch(() => undefined);
    report.settings = JSON.parse(await fs.readFile(path.join(profile, 'user-data/User/settings.json'), 'utf8').catch(() => '{}'));
    report.extensionDirectories = await fs.readdir(path.join(profile, 'extensions')).catch(() => []);
    report.extensionCatalog = JSON.parse(await fs.readFile(path.join(profile, 'extensions/extensions.json'), 'utf8').catch(() => '[]'));
    throw error;
  }
  finally {
    await close().catch(error => { report.closeError = String(error); });
    const resolved = path.resolve(root);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir())); assert(path.basename(resolved).startsWith('vscmdr-rename-'));
    if (!report.closeError) { console.log('Removing verified temporary directory: ' + resolved); await fs.rm(resolved, { recursive: true, force: true }); report.cleaned = true; }
    await fs.writeFile(path.join(evidence, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
