// Native wheel regression: synthetic DOM WheelEvents do not perform scrolling.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { createServer } = require('node:net');
const { reader, workbench, closeWorkbench } = require('./cdp.cjs');
const run = promisify(execFile), project = path.resolve(__dirname, '..');
const version = require('../prototype/package.json').version;
const exe = process.env.VSCMDR_TEST_EXE ?? path.join(project, 'dist', `VscMdR-${version}-win-x64`, 'VscMdR.exe');
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, `docs/verification/v${version}/table-scroll`));
const checks = [];
let root, port, page, browser, testedVersion = version;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label, timeout = 15000) {
  const end = Date.now() + timeout; let error;
  while (Date.now() < end) { try { const value = await fn(); if (value) return value; } catch (e) { error = e; } await delay(50); }
  throw new Error(label + (error ? ': ' + error.message : ''));
}
const evaluate = expression => page.evaluate(expression);
async function check(name, fn) {
  try { await fn(); checks.push({ name, passed: true }); console.log('PASS ' + name); }
  catch (error) { checks.push({ name, passed: false, error: error.stack }); console.error('FAIL ' + name + ': ' + error.message); }
}
async function wheel(selector, deltaX, deltaY) {
  await evaluate('document.querySelector(' + JSON.stringify(selector) + ').scrollIntoView({block:"center"})');
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');
  const target = await evaluate('(()=>{const element=document.querySelector(' + JSON.stringify(selector) + ');const r=element.getBoundingClientRect(),clip=element.closest("#table-panel")?element.getBoundingClientRect():document.getElementById("document").getBoundingClientRect();const left=Math.max(r.left,clip.left),top=Math.max(r.top,clip.top),right=Math.min(r.right,clip.right),bottom=Math.min(r.bottom,clip.bottom);if(right-left<10||bottom-top<10)throw Error("Wheel target not visible");const x=left+Math.min(50,(right-left)/2),y=top+Math.min(30,(bottom-top)/2);if(!element.contains(document.elementFromPoint(x,y)))throw Error("Wheel hit-test is outside the intended table");window.__wheelTarget=element;window.__wheelHits=[];return {x,y,before:document.getElementById("document").scrollTop,localLeft:element.scrollLeft,localTop:element.scrollTop}})()');
  // For an OOPIF target the Input coordinates are in its own viewport.
  await page.cdp.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x: target.x, y: target.y });
  await page.cdp.call('Input.dispatchMouseEvent', { type: 'mouseWheel', x: target.x, y: target.y, deltaX, deltaY });
  await until(() => evaluate('window.__wheelHits.some(hit=>hit.trusted && hit.correctTarget)'), 'native wheel must hit the intended table', 3000);
  await delay(200);
  return target;
}
async function inlineScroll(index) {
  const selector = index === 'html' ? '#content .raw-scroll-test' : '#content [data-table-index="' + index + '"] .table-scroll';
  const before = await wheel(selector, 0, 350);
  await until(async () => await evaluate('document.getElementById("document").scrollTop') > before.before + 50, 'vertical wheel should scroll the document', 1500);
}
async function main() {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-table-scroll-'));
  const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); port = server.address().port;
  await new Promise(resolve => server.close(resolve)); await fs.mkdir(evidence, { recursive: true });
  const code = process.env.VSCMDR_TEST_CODE ?? path.join((await fs.readFile(path.join(project, 'prototype/.audit/runtime-path.txt'), 'utf8')).trim(), 'Code.exe');
  const env = { ...process.env, VSCMDR_TEST_MODE: '1', VSCMDR_TEST_ROOT: root, VSCMDR_TEST_PORT: String(port) };
  testedVersion = (await run(exe, ['--quiet', '--version'], { windowsHide: true, timeout: 10000 })).stdout.trim();
  const padding = 'Paragraph between tables for wheel scrolling.\n\n'.repeat(25);
  const wide = 'W'.repeat(100);
  const source = '# Table wheel\n\n' + padding + '| A | B |\n|---|---|\n| one | two |\n\n' + padding
    + '| A | B | C |\n|---|---|---|\n| ' + wide + ' | ' + wide + ' | ' + wide + ' |\n\n' + padding
    + '<table><tr><th>Raw HTML</th></tr><tr><td>Cell</td></tr></table>\n\n' + padding
    + '| Tall | Value |\n|---|---|\n' + Array.from({ length: 80 }, (_, i) => '| Row ' + i + ' | Data |\n').join('') + '\n' + padding;
  const file = path.join(root, 'table-wheel.md'); await fs.writeFile(file, source);
  await run(exe, ['--quiet', '--code', code, '--open', file], { env, windowsHide: true, timeout: 30000 });
  page = await until(() => reader(port, false, file, 500), 'reader'); browser = await workbench(port);
  await browser.call('Page.bringToFront'); await browser.call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await until(() => evaluate('document.body.dataset.contentReady === "true"'), 'committed document');
  await evaluate('(()=>{const raw=[...document.querySelectorAll("#content table")].find(table=>!table.closest(".reader-table"));raw.closest(".table-scroll").classList.add("raw-scroll-test");document.addEventListener("wheel",event=>{window.__wheelHits?.push({trusted:event.isTrusted,correctTarget:window.__wheelTarget?.contains(event.target)===true,deltaX:event.deltaX,deltaY:event.deltaY})},{capture:true,passive:false})})()');

  await check('vertical wheel over a narrow Markdown table scrolls the document', () => inlineScroll(0));
  await check('vertical wheel over a wide Markdown table scrolls the document', () => inlineScroll(1));
  await check('wide tables retain native horizontal wheel scrolling', async () => {
    const selector = '#content [data-table-index="1"] .table-scroll';
    assert(await evaluate('(()=>{const e=document.querySelector(' + JSON.stringify(selector) + ');return e.scrollWidth>e.clientWidth+100})()'));
    const before = await wheel(selector, 300, 0);
    await until(async () => await evaluate('document.querySelector(' + JSON.stringify(selector) + ').scrollLeft') > before.localLeft + 50, 'horizontal wheel should move the table', 1500);
    assert(Math.abs(await evaluate('document.getElementById("document").scrollTop') - before.before) < 2);
  });
  await check('vertical wheel over a raw HTML table scrolls the document', () => inlineScroll('html'));
  await check('expanded tall tables scroll inside their own viewport', async () => {
    await evaluate('document.querySelectorAll("[data-table-open]")[2].click()');
    const before = await wheel('#table-viewport', 0, 350);
    await until(async () => await evaluate('document.getElementById("table-viewport").scrollTop') > before.localTop + 50, 'expanded table should scroll', 1500);
    assert(Math.abs(await evaluate('document.getElementById("document").scrollTop') - before.before) < 2);
  });
  await check('expanded table boundaries do not scroll the background and closing restores wheel scrolling', async () => {
    await evaluate('const viewport=document.getElementById("table-viewport");viewport.scrollTop=viewport.scrollHeight');
    const before = await wheel('#table-viewport', 0, 350);
    assert(Math.abs(await evaluate('document.getElementById("document").scrollTop') - before.before) < 2);
    assert.equal(await evaluate('getComputedStyle(document.getElementById("table-viewport")).overscrollBehaviorY'), 'contain');
    await evaluate('document.getElementById("table-close").click()');
    await inlineScroll(0);
  });
  assert.equal(await fs.readFile(file, 'utf8'), source);
}
main().catch(error => { checks.push({ name: 'setup or teardown', passed: false, error: error.stack }); console.error(error); }).finally(async () => {
  page?.cdp.close(); browser?.close(); if (port) await closeWorkbench(port).catch(() => {});
  const failed = checks.filter(item => !item.passed).length;
  await fs.mkdir(evidence, { recursive: true });
  await fs.writeFile(path.join(evidence, 'results.json'), JSON.stringify({ version: testedVersion, executable: exe, checks, passed: checks.length - failed, failed }, null, 2));
  if (root) {
    const absolute = path.resolve(root); assert.equal(path.dirname(absolute), path.resolve(os.tmpdir())); assert(path.basename(absolute).startsWith('vscmdr-table-scroll-'));
    await fs.rm(absolute, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  }
  process.exitCode = failed ? 1 : 0;
});
