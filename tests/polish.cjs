// Focused 0.4 acceptance: run after packaging; uses only its own temporary profile.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { reader, workbench, titlebarAction, closeWorkbench } = require('./cdp.cjs');

const project = path.resolve(__dirname, '..');
const version = require('../prototype/package.json').version;
const executable = path.join(project, 'dist', 'VscMdR-' + version + '-win-x64', 'VscMdR.exe');
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, 'docs', 'verification', 'v' + version, 'critical'));
const results = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let root, env, port, page, first, second, large, browser;
async function until(fn, label, timeout = 30000) {
  const end = Date.now() + timeout; let error;
  while (Date.now() < end) {
    try { const value = await fn(); if (value) return value; } catch (e) { error = e; }
    await delay(100);
  }
  throw new Error('Timed out: ' + label + (error ? '; ' + error.message : ''));
}
async function check(name, run) {
  const start = Date.now();
  await run();
  const result = {name, passed:true, elapsedMs:Date.now()-start};
  results.push(result); console.log('PASS ' + name + ' (' + result.elapsedMs + ' ms)');
}
async function launch(args) {
  await new Promise((resolve,reject)=>{
    const child=spawn(executable,['--quiet',...args],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    let error='';const timeout=setTimeout(()=>{child.kill();reject(new Error('Launcher timed out'));},30000);
    child.stderr.on('data',data=>error+=data);child.once('error',e=>{clearTimeout(timeout);reject(e);});
    child.once('close',code=>{clearTimeout(timeout);code===0?resolve():reject(new Error('Launcher '+code+': '+error));});
  });
}
async function attach(file, committed = true) {
  page?.cdp.close(); page = undefined;
  page = await until(()=>reader(port,false,file,1000),'reader '+path.basename(file));
  if (committed) await until(()=>page.evaluate('document.getElementById("state").textContent.startsWith("只读") && Boolean(document.querySelector("#content h1"))'),'committed body',90000);
  return page;
}
async function open(file) { await launch(['--open',file]); return attach(file); }
async function evaluate(source) { return page.evaluate(source); }
async function key(key, code, virtualKey, shift = false) {
  await browser.call('Input.dispatchKeyEvent',{type:'keyDown',key,code,windowsVirtualKeyCode:virtualKey,modifiers:shift?8:0});
  await browser.call('Input.dispatchKeyEvent',{type:'keyUp',key,code,windowsVirtualKeyCode:virtualKey,modifiers:shift?8:0});
}
async function capture(name) {
  const shot=await browser.call('Page.captureScreenshot',{format:'png'});
  await fs.writeFile(path.join(evidence,name),Buffer.from(shot.data,'base64'));
}
async function close() {
  page?.cdp.close(); page=undefined; browser?.close(); browser=undefined;
  await closeWorkbench(port);
  const marker=await fs.readFile(path.join(root,'active.pid'),'utf8').catch(()=> '');
  if(marker)await until(()=>{try{process.kill(Number(marker.split(' ')[0]),0);return false;}catch{return true;}},'extension exit');
}
async function main() {
  await fs.mkdir(evidence,{recursive:true});
  root=await fs.mkdtemp(path.join(os.tmpdir(),'vscmdr-polish-'));
  port=29000+Math.floor(Math.random()*800);
  const code=process.env.VSCMDR_TEST_CODE??path.join((await fs.readFile(path.join(project,'prototype/.audit/runtime-path.txt'),'utf8')).trim(),'Code.exe');
  env={...process.env,VSCMDR_TEST_MODE:'1',VSCMDR_TEST_ROOT:root,VSCMDR_TEST_PORT:String(port)};
  await fs.writeFile(path.join(evidence,'active-run.json'),JSON.stringify({root,port}));
  first=path.join(root,'阅读测试.md');second=path.join(root,'第二篇.markdown');large=path.join(root,'large-64.md');
  await fs.writeFile(first,'# 阅读测试\n\n关键：这是第一页。\n\n## 第一章\n\n'+('一段用于阅读位置和侧栏测试的正文。\n\n'.repeat(120))+'## 第二章\n\n关键：这是第二处。\n\n```js\nconst value = 1;\n```\n');
  await fs.writeFile(second,'# 第二篇\n\n另一个文档。\n');
  const sourceHash=createHash('sha256').update(await fs.readFile(first)).digest('hex');
  const data=Buffer.alloc(64*1048576,120);
  for(let i=4094;i<data.length;i+=4096){data[i]=10;data[i+1]=10;}
  data.write('# Large document\n\n');data.write('END-OF-DOCUMENT',data.length-20);
  await fs.writeFile(large,data);

  await check('native open, dedicated trust settings and Markdown tab icon',async()=>{
    await launch(['--code',code,'--open',first]);await attach(first);
    browser=await until(()=>workbench(port),'workbench');
    const settings=JSON.parse(await fs.readFile(path.join(root,'user-data/User/settings.json'),'utf8'));
    assert.equal(settings['security.workspace.trust.banner'],'never');
    assert.equal(settings['security.workspace.trust.startupPrompt'],'never');
    assert.equal(settings['security.workspace.trust.untrustedFiles'],'open');
    assert.equal(settings['workbench.iconTheme'],'vscmdr-file-icons');
    assert.equal(await browser.evaluate('Boolean(document.querySelector(".part.banner")?.getBoundingClientRect().height > 0)'),false);
    assert.equal(await browser.evaluate('Boolean(document.querySelector(".tab.active .file-icon"))'),true);
    assert.equal(await evaluate('Boolean(document.getElementById("toolbar"))'),false);
  });
  await check('native outline action and collapsed rail preserve the configured width',async()=>{
    await titlebarAction(port,'gear','阅读设置');
    await until(()=>evaluate('!document.getElementById("settings").hidden'),'settings');
    await evaluate('(()=>{const e=document.querySelector("[name=outlineWidthPx]");e.value="360";e.dispatchEvent(new Event("change",{bubbles:true}));})()');
    await until(()=>evaluate('document.documentElement.style.getPropertyValue("--outline-width")==="360px"'),'saved width');
    await evaluate('document.getElementById("settings-close").click()');
    await titlebarAction(port,'layout-sidebar-left');
    await until(()=>evaluate('document.documentElement.dataset.outline==="false"'),'collapsed outline');
    assert.equal(await evaluate('getComputedStyle(document.getElementById("outline-rail")).display'),'flex');
    await evaluate('document.getElementById("outline-open").click()');
    await until(()=>evaluate('document.documentElement.dataset.outline==="true"'),'expanded outline');
    assert.equal(await evaluate('Math.round(document.getElementById("outline-pane").getBoundingClientRect().width)'),360);
    await capture('reader.png');
  });
  await check('outline folds and filter survive a hidden Webview recreation',async()=>{
    await evaluate('(()=>{document.getElementById("collapse-all").click();const e=document.getElementById("outline-filter");e.value="章";e.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await open(second);await open(first);
    assert.equal(await evaluate('document.getElementById("outline-filter").value'),'章');
    await evaluate('document.getElementById("outline-clear").click()');
    assert(await evaluate('document.querySelectorAll("#outline ol[hidden]").length>0'));
  });
  await check('Chinese composition and native F3 locate the committed query',async()=>{
    await titlebarAction(port,'search');
    await until(()=>evaluate('!document.getElementById("findbar").hidden'),'find bar');
    await evaluate('(()=>{const e=document.getElementById("query");e.dispatchEvent(new CompositionEvent("compositionstart"));e.value="关键";e.dispatchEvent(new InputEvent("input",{bubbles:true,isComposing:true}));})()');
    await delay(200);assert.equal(await evaluate('document.getElementById("find-count").textContent'),'');
    await evaluate('document.getElementById("query").dispatchEvent(new CompositionEvent("compositionend"));');
    await until(()=>evaluate('document.getElementById("find-count").textContent==="1 / 2"'),'query committed');
    await key('F3','F3',114);
    await until(()=>evaluate('document.getElementById("find-count").textContent==="2 / 2"'),'native F3');
    await delay(300);
    assert.equal(await evaluate('document.getElementById("find-count").textContent'),'2 / 2');
    await evaluate('document.getElementById("find-close").click()');
    await delay(300);
    assert.equal(await evaluate('document.getElementById("findbar").hidden'),true);
  });
  await check('narrow outline overlay closes without losing the wide sidebar width',async()=>{
    await browser.call('Emulation.setDeviceMetricsOverride',{width:620,height:800,deviceScaleFactor:1,mobile:false});
    await until(()=>evaluate('window.innerWidth<=700'),'narrow viewport');
    await evaluate('document.getElementById("outline-open").click()');
    assert.equal(await evaluate('document.getElementById("outline-pane").getAttribute("aria-modal")'),'true');
    assert.equal(await evaluate('document.getElementById("document").inert'),true);
    await capture('narrow-outline.png');
    await evaluate('document.getElementById("outline-close").click()');
    assert.equal(await evaluate('document.getElementById("document").inert'),false);
    await browser.call('Emulation.clearDeviceMetricsOverride');
    await until(()=>evaluate('window.innerWidth>700'),'wide viewport');
    assert.equal(await evaluate('document.documentElement.style.getPropertyValue("--outline-width")'),'360px');
  });
  await check('recent list filters and removes an individual file',async()=>{
    await titlebarAction(port,'gear','最近阅读');
    await until(()=>evaluate('!document.getElementById("recent-panel").hidden'),'recent panel');
    await evaluate('(()=>{const e=document.getElementById("recent-filter");e.value="第二篇";e.dispatchEvent(new Event("input",{bubbles:true}));})()');
    assert.equal(await evaluate('document.querySelectorAll("#recent-list .recent-row").length'),1);
    await evaluate('document.querySelector("#recent-list .recent-remove").click()');
    await until(()=>evaluate('document.getElementById("recent-list").textContent==="没有匹配的记录"'),'removed record');
    await evaluate('document.getElementById("recent-close").click()');
  });
  await check('64 MiB document fully opens and an in-place refresh can be cancelled',async()=>{
    await launch(['--open',large]);await attach(large);
    assert.equal(await evaluate('document.body.dataset.large'),'true');
    assert(await evaluate('document.getElementById("mode-state").textContent.includes("64.0 MiB")'));
    assert(await evaluate('document.querySelector("#content > section:last-child").textContent.includes("END-OF-DOCUMENT")'));
    await titlebarAction(port,'refresh');
    await until(()=>evaluate('!document.getElementById("cancel-load").hidden'),'cancel available');
    await evaluate('document.getElementById("cancel-load").click()');
    await until(()=>evaluate('document.getElementById("notice").textContent.includes("取消")'),'cancelled load');
    await titlebarAction(port,'refresh');
    await until(()=>evaluate('document.getElementById("state").textContent==="只读" && document.getElementById("notice").textContent===""'),'refreshed large body',90000);
    assert.equal(await evaluate('document.body.dataset.large'),'true');
    assert(await evaluate('document.getElementById("mode-state").textContent.includes("64.0 MiB")'));
    assert(await evaluate('document.querySelector("#content > section:last-child").textContent.includes("END-OF-DOCUMENT")'));
    const blocks=await evaluate('document.querySelectorAll("#content > section").length');assert(blocks>16000);
    assert.equal(await evaluate('Boolean(document.getElementById("allow-large"))'),false);
    console.log('Real 64 MiB Webview: '+blocks+' blocks');
  });
  await check('reopening a regular document retains preferences and original source bytes',async()=>{
    await open(first);
    assert.equal(await evaluate('document.documentElement.style.getPropertyValue("--outline-width")'),'360px');
    assert.equal(createHash('sha256').update(await fs.readFile(first)).digest('hex'),sourceHash);
  });
  await close();
  const relative=path.relative(os.tmpdir(),root);
  assert(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('vscmdr-polish-'));
  await fs.rm(root,{recursive:true,force:true});
}
main().then(async()=>{
  await fs.writeFile(path.join(evidence,'gui-results.json'),JSON.stringify({version,scope:'critical-only',runAt:new Date().toISOString(),results},null,2)+'\n');
  console.log('Focused GUI checks: '+results.length+' passed');
}).catch(async error=>{
  console.error(error.stack);
  if(evidence)await fs.writeFile(path.join(evidence,'gui-results.json'),JSON.stringify({version,scope:'critical-only',results,error:String(error)},null,2)+'\n').catch(()=>{});
  if(root&&port)await close().catch(()=>{});
  process.exitCode=1;
});
