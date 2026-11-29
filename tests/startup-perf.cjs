// Focused startup acceptance. Uses its own temporary profile and closes only it.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createServer } = require('node:net');
const { reader, workbench, closeWorkbench, titlebarAction } = require('./cdp.cjs');
const project = path.resolve(__dirname, '..');
const version = require('../prototype/package.json').version;
const targetVersion = process.env.VSCMDR_BENCH_VERSION ?? version;
assert(['0.4.0', version].includes(targetVersion));
const baseline = targetVersion !== version;
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, 'docs/verification/v' + version + '/startup'));
const bundleName = baseline ? 'VscMdr' : 'VscMdR';
const executable = path.join(project, 'dist/' + bundleName + '-' + targetVersion + '-win-x64/' + bundleName + '.exe');
const report = { version: targetVersion, date: '2026-11-29', scope: baseline ? 'startup-timing-only' : 'startup-critical-only',
  timing: 'same machine; OS caches not cleared; foreground window; includes CDP observation; first-content notification is not a pixel-level paint metric',
  results: [], measurements: [] };
let root, profile, port, env, page, browser, windowOpen = false;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label, timeout = 45000) {
  const deadline = Date.now() + timeout; let error;
  while (Date.now() < deadline) {
    try { const result = await fn(); if (result) return result; } catch (e) { error = e; }
    await delay(25);
  }
  throw new Error('Timed out: ' + label + (error ? '; ' + error.message : ''));
}
async function check(name, fn) { await fn(); report.results.push({ name, passed: true }); console.log('PASS ' + name); }
async function launch(file, code) {
  const started = Date.now(), start = performance.now();
  await new Promise((resolve, reject) => {
    const child = spawn(executable, ['--quiet', '--data-dir', profile, ...(code ? ['--code', code] : []), '--open', file],
      { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    const timeout = setTimeout(() => { child.kill(); reject(new Error('Launcher timeout')); }, 30000);
    let error = ''; child.stderr.on('data', value => { error += value; });
    child.once('error', e => { clearTimeout(timeout); reject(e); });
    child.once('close', status => { clearTimeout(timeout); status === 0 ? resolve() : reject(new Error('Launcher ' + status + ': ' + error)); });
  });
  windowOpen = true;
  return { started, start, launcherExitMs: Math.round(performance.now() - start) };
}
async function attach(file, complete = true) {
  page?.cdp.close(); page = undefined;
  browser ??= await until(() => workbench(port), 'workbench');
  await browser.call('Page.bringToFront');
  page = await until(() => reader(port, false, file, 300), 'reader ' + path.basename(file));
  if (complete) await until(() => page.evaluate('document.getElementById("state").textContent === "只读" && Boolean(document.querySelector("#content h1"))'), 'committed document', 60000);
}
async function measure(file, name, code) {
  const timing = await launch(file, code); await attach(file);
  await page.evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
  const detail = await page.evaluate('({first:Number(document.body.dataset.firstContentAt),full:Number(document.body.dataset.renderedAt),script:Number(document.body.dataset.pageStartedAt),blocks:document.querySelectorAll("#content > section").length})');
  const row = { name, bytes: (await fs.stat(file)).size, launcherExitMs: timing.launcherExitMs,
    firstContentReportedMs: detail.first > 0 ? detail.first - timing.started : null,
    fullCommitReportedMs: detail.full > 0 ? detail.full - timing.started : null,
    observedBodyPlusTwoFramesMs: Math.round(performance.now() - timing.start), webviewScriptStartMs: detail.script - timing.started, blocks: detail.blocks };
  if (!baseline) assert(row.firstContentReportedMs >= 0 && row.fullCommitReportedMs >= row.firstContentReportedMs);
  report.measurements.push(row); console.log(JSON.stringify(row));
  return row;
}
async function closeOwnWindow() {
  page?.cdp.close(); page = undefined; browser?.close(); browser = undefined;
  if (!windowOpen) return;
  await closeWorkbench(port);
  windowOpen = false;
  const marker = await fs.readFile(path.join(profile, 'active.pid'), 'utf8').catch(() => '');
  if (marker) {
    const pid = Number(marker.split(' ')[0]);
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, 'extension exit', 30000);
  }
}
async function main() {
  await fs.mkdir(evidence, { recursive: true });
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-speed-')); profile = path.join(root, 'profile');
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  env = { ...process.env, VSCMDR_TEST_MODE: '1', VSCMDR_TEST_ROOT: profile, VSCMDR_TEST_PORT: String(port) };
  const code = process.env.VSCMDR_TEST_CODE ?? path.join((await fs.readFile(path.join(project, 'prototype/.audit/runtime-path.txt'), 'utf8')).trim(), 'Code.exe');
  const first = path.join(root, 'first.md'), second = path.join(root, 'second.md'), third = path.join(root, 'third.md'), large = path.join(root, 'large.md');
  // Fixed content keeps the timing sample independent of README edits.
  const text = '# Startup sample\n\n' + 'A local Markdown paragraph with **bold** text and `inline code`.\n\n'.repeat(90);
  await fs.writeFile(first, text + '\n[BENCH_NEXT](third.md)\n');
  await fs.writeFile(second, text); await fs.writeFile(third, '# Target\n\nReturn to the reading position.\n');
  const initialHash = createHash('sha256').update(await fs.readFile(first)).digest('hex');
  const largeData = Buffer.alloc(24 * 1048576, 120);
  for (let i = 4094; i < largeData.length; i += 4096) { largeData[i] = 10; largeData[i + 1] = 10; }
  largeData.write('# Large startup sample\n\n'); largeData.write('END-OF-DOCUMENT', largeData.length - 20);
  await fs.writeFile(large, largeData);
  try {
    if (baseline) {
      await measure(first, 'fresh profile', code);
      await measure(second, 'existing window new document');
      await measure(large, 'existing window 24 MiB document');
      await closeOwnWindow();
      for (let i = 1; i <= 3; i++) { await measure(first, 'existing profile restart ' + i); await closeOwnWindow(); }
      return;
    }
    await check('fresh isolated profile opens directly in the readonly reader', async () => {
      await measure(first, 'fresh profile', code);
      assert.equal(await page.evaluate('Boolean(document.getElementById("toolbar"))'), false);
    });
    await check('an existing window opens a new document and restores a cached tab position', async () => {
      await page.evaluate('(()=>{const e=document.getElementById("document");e.scrollTop=(e.scrollHeight-e.clientHeight)*0.55;window.dispatchEvent(new Event("blur"));})()');
      await measure(second, 'existing window new document');
      await launch(first); await attach(first);
      const ratio = await page.evaluate('(()=>{const e=document.getElementById("document");return e.scrollTop/Math.max(1,e.scrollHeight-e.clientHeight)})()');
      assert(ratio > 0.35 && ratio < 0.75, 'restored ratio ' + ratio);
    });
    await check('cross-document navigation and Back preserve the readonly path and reading position', async () => {
      await page.evaluate('[...document.querySelectorAll("#content a")].find(e=>e.textContent==="BENCH_NEXT").click()');
      await attach(third);
      await titlebarAction(port, 'arrow-left'); await attach(first);
      const ratio = await page.evaluate('(()=>{const e=document.getElementById("document");return e.scrollTop/Math.max(1,e.scrollHeight-e.clientHeight)})()');
      assert(ratio > 0.35 && ratio < 0.75, 'back ratio ' + ratio);
    });
    await check('a large first open shows a partial body before the complete DOM commit', async () => {
      const row = await measure(large, 'existing window 24 MiB document');
      assert(row.fullCommitReportedMs - row.firstContentReportedMs > 50, 'first content must precede completion');
      assert(await page.evaluate('document.getElementById("content").lastElementChild.textContent.includes("END-OF-DOCUMENT")'));
    });
    await check('cancelling a large refresh preserves the old snapshot and a retry completes', async () => {
      const oldHeading = await page.evaluate('document.querySelector("#content h1").textContent');
      largeData.fill(32, 0, 40); largeData.write('# Updated large document\n\n'); await fs.writeFile(large, largeData);
      await titlebarAction(port, 'refresh');
      await until(() => page.evaluate('!document.getElementById("cancel-load").hidden'), 'cancel available');
      await page.evaluate('document.getElementById("cancel-load").click()');
      await until(() => page.evaluate('document.getElementById("state").textContent.includes("旧快照")'), 'old snapshot');
      assert.equal(await page.evaluate('document.querySelector("#content h1").textContent'), oldHeading);
      await titlebarAction(port, 'refresh');
      await until(() => page.evaluate('document.getElementById("state").textContent === "只读" && document.querySelector("#content h1").textContent === "Updated large document"'), 'refresh retry', 60000);
    });
    await closeOwnWindow();
    await check('three process restarts reuse the profile and display the saved document', async () => {
      for (let i = 1; i <= 3; i++) { await measure(first, 'existing profile restart ' + i); await closeOwnWindow(); }
    });
    assert.equal(createHash('sha256').update(await fs.readFile(first)).digest('hex'), initialHash);
    report.results.push({ name: 'readonly source bytes remain unchanged', passed: true });
    report.passed = report.results.length;
  } catch (error) {
    report.error = error.stack ?? String(error);
    report.pageErrors = page?.cdp.events.filter(event => event.method === 'Runtime.exceptionThrown').map(event => event.params.exceptionDetails.text);
    throw error;
  } finally {
    await closeOwnWindow().catch(error => { report.closeError = String(error); });
    const resolved = path.resolve(root), temporary = path.resolve(os.tmpdir());
    assert.equal(path.dirname(resolved), temporary); assert(path.basename(resolved).startsWith('vscmdr-speed-'));
    if (!report.closeError) {
      console.log('Removing verified temporary directory: ' + resolved);
      await fs.rm(resolved, { recursive: true, force: true }); report.cleaned = true;
    }
    await fs.writeFile(path.join(evidence, baseline ? 'baseline-' + targetVersion + '.json' : 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
