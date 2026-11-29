const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { reader, workbench, titlebarAction, closeWorkbench } = require('./cdp.cjs');
const run = promisify(execFile);
const project = path.resolve(__dirname, '..');
const version = require('../prototype/package.json').version;
const language = require('../scripts/language-pack.lock.json');
const release = path.join(project, 'dist', 'VscMdR-' + version + '-win-x64');
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, 'docs/verification/audit-20261128/locale'));
const results = [];
let root, profile, port, code, active;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label) {
  const end = Date.now() + 30000; let error;
  while (Date.now() < end) { try { const result = await fn(); if (result) return result; } catch (e) { error = e; } await delay(100); }
  throw new Error('Timed out: ' + label + (error ? '; ' + error.message : ''));
}
async function check(name, fn) { await fn(); results.push({ name, passed: true }); console.log('PASS ' + name); }
async function readCatalog(file) {
  // VS Code may rebuild this cache after startup. Observe its completed JSON
  // rather than treating a mid-write read as a failed repair.
  return until(async () => {
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    return value?.['zh-cn']?.translations?.vscode ? value : undefined;
  }, 'completed language catalog');
}
async function launch(file) {
  await run(path.join(release, 'VscMdR.exe'), ['--quiet', '--data-dir', profile, '--code', code, '--open', file], {
    env: { ...process.env, VSCMDR_TEST_MODE: '1', VSCMDR_TEST_PORT: String(port) }, windowsHide: true, timeout: 20000
  });
}
async function page(file) {
  active?.cdp.close(); await delay(200);
  const browser = await until(() => workbench(port), 'workbench');
  try { await browser.call('Page.bringToFront'); } finally { browser.close(); }
  active = await until(() => reader(port, false, file), 'reader');
  await until(() => active.evaluate('document.querySelector("#content h1")?.textContent === "VscMdR"'), 'Markdown render');
  return active;
}
async function close() {
  active?.cdp.close(); active = undefined;
  await closeWorkbench(port).catch(() => {});
  await until(async () => { try { await fetch('http://127.0.0.1:' + port + '/json/list'); return false; } catch { return true; } }, 'browser exit');
  const marker = await fs.readFile(path.join(profile, 'active.pid'), 'utf8').catch(() => '');
  if (marker) await until(() => { try { process.kill(Number(marker.split(' ')[0]), 0); return false; } catch { return true; } }, 'extension exit');
  await delay(400);
}
async function chromeLanguage() {
  const browser = await workbench(port);
  try { return await browser.evaluate('({lang:document.documentElement.lang,more:document.querySelector(".part.titlebar .codicon-toolbar-more")?.getAttribute("aria-label"),applicationMenu:document.querySelector(".part.titlebar .menubar-menu-button")?.getAttribute("aria-label")})'); }
  finally { browser.close(); }
}
(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-locale-'));
  profile = path.join(root, '中文 数据'); port = 33200 + Math.floor(Math.random() * 300);
  code = process.env.VSCMDR_TEST_CODE ?? path.join((await fs.readFile(path.join(project, 'prototype/.audit/runtime-path.txt'), 'utf8')).trim(), 'Code.exe');
  const source = path.join(project, 'README.md'), catalogFile = path.join(profile, 'user-data/languagepacks.json');
  await fs.mkdir(evidence, { recursive: true });
  const sourceHash = crypto.createHash('sha256').update(await fs.readFile(source)).digest('hex');
  await check('a fresh Unicode data directory displays Simplified Chinese on its first launch', async () => {
    await launch(source); await page(source);
    const ui = await until(async () => { const state = await chromeLanguage(); return state.more?.includes('更多操作') && state; }, 'Chinese workbench');
    const catalog = (await readCatalog(catalogFile));
    assert(catalog['zh-cn']); assert.equal(catalog['zh-cn'].extensions[0].version, language.version);
    const relative = path.relative(profile, catalog['zh-cn'].translations.vscode);
    assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    await fs.writeFile(path.join(evidence, 'first-launch.json'), JSON.stringify(ui, null, 2));
  });
  await check('Chinese reading controls work while global extension and VS Code updates remain disabled', async () => {
    const p = await page(source); await titlebarAction(port, 'gear', '阅读设置');
    await until(() => p.evaluate('!document.getElementById("settings").hidden'), 'settings');
    await p.evaluate('document.getElementById("settings-close").click()');
    const settings = JSON.parse(await fs.readFile(path.join(profile, 'user-data/User/settings.json'), 'utf8'));
    assert.equal(settings['extensions.autoUpdate'], 'off'); assert.equal(settings['extensions.autoCheckUpdates'], false);
    assert.equal(settings['update.mode'], 'none');
    const browser = await workbench(port);
    try { const shot = await browser.call('Page.captureScreenshot', { format: 'png' }); await fs.writeFile(path.join(evidence, 'reader.png'), Buffer.from(shot.data, 'base64')); }
    finally { browser.close(); }
  });
  await check('hot opens reuse the existing Chinese catalog without requesting a restart', async () => {
    const before = (await readCatalog(catalogFile));
    await launch(source); await page(source);
    assert.deepEqual((await readCatalog(catalogFile)), before);
    assert((await chromeLanguage()).more.includes('更多操作'));
    await close();
  });
  await check('a structurally invalid language catalog is repaired instead of trusting a stray path', async () => {
    const valid = (await readCatalog(catalogFile));
    await fs.writeFile(catalogFile, JSON.stringify({'zh-cn': null, unrelated: valid['zh-cn'].translations.vscode}));
    await launch(source); await page(source);
    assert((await chromeLanguage()).more.includes('更多操作'));
    assert.equal((await readCatalog(catalogFile))['zh-cn'].extensions[0].version, language.version);
    await close();
  });
  await check('invalid UTF-8 in a language catalog cannot prevent a Markdown file from opening', async () => {
    await fs.writeFile(catalogFile, Buffer.from([0xff, 0xfe, 0x22, 0x7b]));
    await launch(source); await page(source);
    assert((await chromeLanguage()).more.includes('更多操作'));
    assert((await readCatalog(catalogFile))['zh-cn']);
    await close();
  });
  await check('a catalog outside the selected data directory is replaced with the local bundled pack', async () => {
    const valid = (await readCatalog(catalogFile));
    const external = path.join(root, 'outside', 'main.i18n.json');
    await fs.mkdir(path.dirname(external), { recursive: true }); await fs.writeFile(external, 'external content remains unchanged');
    const local = valid['zh-cn'].translations.vscode;
    valid['zh-cn'].translations.vscode = external; valid.unrelated = local;
    await fs.writeFile(catalogFile, JSON.stringify(valid));
    await launch(source); await page(source);
    assert((await chromeLanguage()).more.includes('更多操作'));
    assert.equal(path.relative(local, (await readCatalog(catalogFile))['zh-cn'].translations.vscode), '');
    assert.equal(await fs.readFile(external, 'utf8'), 'external content remains unchanged');
    await close();
  });
  await check('an app redeployment preserves a newer installed language pack and its catalog', async () => {
    // Model the local state after VS Code has successfully installed an update;
    // this fixture does not claim a newer public package has been published.
    const newerVersion = '1.131.2026090408', folder = language.id + '-' + newerVersion;
    const target = path.join(profile, 'extensions', folder);
    await fs.cp(path.join(release, 'extensions', language.directory), target, { recursive: true });
    const manifest = JSON.parse(await fs.readFile(path.join(target, 'package.json'), 'utf8')); manifest.version = newerVersion;
    await fs.writeFile(path.join(target, 'package.json'), JSON.stringify(manifest));
    const catalog = (await readCatalog(catalogFile)), item = catalog['zh-cn'];
    item.extensions[0].version = newerVersion; item.hash = crypto.createHash('md5').update(language.id + newerVersion).digest('hex');
    for (const key of Object.keys(item.translations)) item.translations[key] = path.join(target, path.relative(path.join(profile, 'extensions', language.directory), item.translations[key]));
    await fs.writeFile(catalogFile, JSON.stringify(catalog));
    const registryFile = path.join(profile, 'extensions/extensions.json'), entries = JSON.parse(await fs.readFile(registryFile, 'utf8'));
    const entry = entries.find(e => e.identifier.id.toLowerCase() === language.id);
    entry.version = newerVersion; entry.relativeLocation = folder; entry.location.path = '/' + target.replaceAll('\\', '/');
    await fs.writeFile(registryFile, JSON.stringify(entries));
    await fs.writeFile(path.join(profile, 'extensions/local-vscmdr.vscmdr-prototype-' + version + '/build.id'), 'previous-build');
    await launch(source); await page(source);
    const restored = (await readCatalog(catalogFile))['zh-cn'];
    assert.equal(restored.extensions[0].version, newerVersion); assert.equal(path.relative(restored.translations.vscode, item.translations.vscode), '');
    assert((await chromeLanguage()).more.includes('更多操作'));
  });
  await check('localization and reading never modify the Markdown source', async () => {
    assert.equal(crypto.createHash('sha256').update(await fs.readFile(source)).digest('hex'), sourceHash);
  });
})().catch(error => { console.error(error); results.push({ name: 'locale integration failure', passed: false, error: String(error.stack ?? error) }); process.exitCode = 1; })
.finally(async () => {
  if (profile) try { await close(); } catch (error) { console.error('Cleanup:', error.message); process.exitCode = 1; }
  await fs.mkdir(evidence, { recursive: true }); await fs.writeFile(path.join(evidence, 'results.json'), JSON.stringify({ version, code, results }, null, 2) + '\n');
  if (root && path.dirname(root) === path.resolve(os.tmpdir()) && path.basename(root).startsWith('vscmdr-locale-')) {
    if (!process.exitCode) await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 });
    else console.error('Failed locale fixture retained:', root);
  }
});
