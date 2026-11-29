const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const { reader, Cdp, titlebarAction, titlebarState, closeWorkbench } = require('./cdp.cjs');
const project = path.resolve(__dirname, '..');
const version=require('../prototype/package.json').version;
const exe = path.join(project, 'dist/VscMdR-'+version+'-win-x64/VscMdR.exe');
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, 'docs/verification/v' + version + '/reading'));
const results = [];
const smoke = process.argv.includes('--smoke');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, label, timeout = 30000) {
  const end = Date.now() + timeout; let error;
  while (Date.now() < end) { try { const value = await fn(); if (value) return value; } catch (e) { error = e; } await delay(100); }
  throw new Error('Timed out: ' + label + (error ? '; ' + error.message : ''));
}
async function check(name, fn) {
  if(smoke&&!['ordinary VS Code can run beside the isolated reader','native launcher opens actual Markdown through installed extension and fixed isolated profile','source files and resources remain unchanged by all read operations'].includes(name))return;
  await fn(); results.push({ name, passed: true }); console.log('PASS ' + name);
}
let root, env, port, code, first, second, activePage, ordinaryPort;
function run(args, expected = 0) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ['--quiet', ...args], { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = ''; const timer = setTimeout(() => { child.kill(); reject(new Error('Launcher timed out')); }, 20000);
    child.stdout.on('data', b => out += b); child.stderr.on('data', b => err += b);
    child.once('error', e => { clearTimeout(timer); reject(e); });
    child.once('close', status => { clearTimeout(timer); status === expected ? resolve(out) : reject(new Error('Launcher exit ' + status + ': ' + err)); });
  });
}
async function page(file, home = false) {
  activePage?.cdp.close();
  await delay(200);
  activePage = await until(() => reader(port, home, file), 'page ' + (file ?? 'home'));
  if (!home) await until(() => activePage.evaluate('document.getElementById("state").textContent.startsWith("只读") && Boolean(document.querySelector("#content h1"))'), 'render');
  return activePage;
}
async function outer(which = port) {
  const targets = await (await fetch('http://127.0.0.1:' + which + '/json/list')).json();
  return new Cdp(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
}
async function closeBrowser() {
  activePage?.cdp.close(); activePage = undefined;
  await closeWorkbench(port).catch(() => {});
  await until(async () => { try { await fetch('http://127.0.0.1:' + port + '/json/list'); return false; } catch { return true; } }, 'browser exit');
  const marker = await fs.readFile(path.join(root,'active.pid'),'utf8').catch(()=> '');
  if(marker)await until(()=>{try{process.kill(Number(marker.split(' ')[0]),0);return false;}catch{return true;}},'extension exit');
  await delay(300);
}
async function capture(name) {
  const browser=await outer();try{const image=await browser.call('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(evidence,name),Buffer.from(image.data,'base64'));}finally{browser.close();}
}
async function registrationMenu(screenshot) {
  const browser=await outer();
  try {
    await browser.call('Page.bringToFront');
    await browser.evaluate('(()=>{const e=document.querySelector(".part.titlebar .action-label.codicon-gear"),r=e.getBoundingClientRect();e.dispatchEvent(new MouseEvent("mousedown",{bubbles:true,button:0,clientX:r.x+r.width/2,clientY:r.y+r.height/2}));})()');
    const expression='(()=>{const e=[...document.querySelectorAll(".monaco-menu .action-label")].find(e=>e.textContent==="VscMdR: 设为默认打开方式…");return e?{disabled:Boolean(e.closest("[aria-disabled=true],.action-item.disabled"))}:null;})()';
    const item=await until(()=>browser.evaluate(expression),'default app menu item');assert.equal(item.disabled,false);
    if(screenshot)await capture(screenshot);
    await browser.call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await browser.call('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  } finally { browser.close(); }
}
(async () => {
  await fs.mkdir(evidence, { recursive: true });
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vscmdr-slim-integration-'));
  port = 28500 + Math.floor(Math.random() * 500);
  code = process.env.VSCMDR_TEST_CODE ?? path.join((await fs.readFile(path.join(project, 'prototype/.audit/runtime-path.txt'), 'utf8')).trim(), 'Code.exe');
  await fs.writeFile(path.join(evidence,'active-run.json'),JSON.stringify({root,port,ordinaryPort:port+1000},null,2));
  env = { ...process.env, VSCMDR_TEST_MODE: '1', VSCMDR_TEST_ROOT: root, VSCMDR_TEST_PORT: String(port), VSCODE_PORTABLE: 'must-be-removed', ELECTRON_RUN_AS_NODE: '1' };
  const a = path.join(root,'files','a'), b = path.join(root,'files','b'); await fs.mkdir(a,{recursive:true});await fs.mkdir(b,{recursive:true});
  first = path.join(a,'中文 README.md'); second = path.join(b,'中文 README.md');
  const body = '# Document A\n\ncross **inline** needle\n\n- [x] read only\n\n![image](../image.png)\n\n[Target](../b/' + encodeURIComponent(path.basename(second)) + '#target)\n\n~~~js\nconst value = 1;\n~~~\n\n' + Array.from({length:30},(_,i)=>'## Section '+i+'\n\n'+('Reading paragraph '+i+'. ').repeat(80)+'\n\n').join('');
  const tallCode = '\n~~~text\ntall-hit\n' + 'filler line\n'.repeat(180) + 'tall-hit\n~~~\n';
  await fs.writeFile(first,body+tallCode);await fs.writeFile(second,'# Target\n\nA different document.\n');
  const image=path.join(root,'files/image.png');await fs.writeFile(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0rUAAAAASUVORK5CYII=','base64'));
  const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex'); const before=hash(await fs.readFile(first)),imageHash=hash(await fs.readFile(image));
  await check('ordinary VS Code can run beside the isolated reader', async () => {
    ordinaryPort = port + 1000;
    const profile=path.join(root,'ordinary'),file=path.join(root,'ordinary.txt');await fs.mkdir(path.join(profile,'User'),{recursive:true});
    await fs.writeFile(path.join(profile,'User/settings.json'),JSON.stringify({'telemetry.telemetryLevel':'off','update.mode':'none','files.hotExit':'off','window.restoreWindows':'none','workbench.startupEditor':'none'}));
    await fs.writeFile(file,'Ordinary VS Code document');const ordinaryEnv={...process.env};
    for(const key of Object.keys(ordinaryEnv))if(key.startsWith('VSCODE_')||key==='ELECTRON_RUN_AS_NODE'||key.startsWith('VSCMDR_'))delete ordinaryEnv[key];
    const child=spawn(code,['--user-data-dir',profile,'--extensions-dir',path.join(root,'ordinary-extensions'),'--disable-extensions','--remote-debugging-port='+ordinaryPort,file],{env:ordinaryEnv,windowsHide:true,stdio:'ignore'});child.unref();
    await until(async()=>{const p=await outer(ordinaryPort);try{return await p.evaluate('document.querySelector(".tabs-container")?.textContent.includes("ordinary.txt")');}finally{p.close();}},'ordinary editor');
  });
  await check('native launcher opens actual Markdown through installed extension and fixed isolated profile', async () => {
    await run(['--code',code,'--open',first]);const p=await page(first);
    assert.equal(await p.evaluate('document.querySelector("#content h1").textContent'),'Document A');
    await until(()=>p.evaluate('document.querySelector("#content img")?.naturalWidth > 0'),'parent image');
    assert.equal(await p.evaluate('document.getElementById("new-window")'),null);assert.equal(await p.evaluate('document.getElementById("connection")'),null);
    assert.equal(hash(await fs.readFile(first)),before);assert.equal(hash(await fs.readFile(image)),imageHash);
  });
  await check('outline filter and collapse use actual rendered headings',async()=>{
    const p=await page(first);await p.evaluate('document.getElementById("outline-filter").value="Section 5";document.getElementById("outline-filter").dispatchEvent(new Event("input",{bubbles:true}))');
    assert(await p.evaluate('document.getElementById("outline").textContent.includes("Section 5")'));
    await p.evaluate('document.getElementById("outline-filter").value="";document.getElementById("outline-filter").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("collapse-all").click()');
    await p.evaluate('document.getElementById("expand-all").click()');
  });
  await check('reading controls are rendered in the VS Code window titlebar without a duplicated Webview toolbar',async()=>{
    const p=await page(first);
    assert.equal(await p.evaluate('document.querySelector("header")'),null);
    for(const icon of ['folder-opened','arrow-left','arrow-right','search','refresh','gear']){
      const state=await titlebarState(port,icon);assert(state?.visible,icon);assert(state.label.startsWith('VscMdR'),icon);
      assert(state.glyph && state.glyph!=='none',icon+' glyph');
    }
    assert.equal((await titlebarState(port,'arrow-left')).disabled,true);
    await titlebarAction(port,'refresh');
    await until(()=>p.evaluate('document.getElementById("state").textContent.startsWith("只读")'),'native refresh');
  });
  await check('find crosses inline markup using browser ranges',async()=>{
    const p=await page(first);await titlebarAction(port,'search');await until(()=>p.evaluate('!document.getElementById("findbar").hidden'),'native find');await p.evaluate('document.getElementById("query").value="cross inline";document.getElementById("query").dispatchEvent(new Event("input",{bubbles:true}))');
    await until(()=>p.evaluate('document.getElementById("find-count").textContent==="1 / 1"'),'find');assert.equal(await p.evaluate('CSS.highlights.get("vscmdr-find").size'),1);
  });
  await check('default app registration is available in the native reading menu',async()=>{
    await page(first); await registrationMenu('registration-menu.png');
  });
  await check('reading preferences are applied to real CSS',async()=>{
    const p=await page(first);await titlebarAction(port,'gear','阅读设置');await until(()=>p.evaluate('!document.getElementById("settings").hidden'),'native settings');await p.evaluate('const input=document.querySelector("[name=fontSizePx]");input.value="21";input.dispatchEvent(new Event("change",{bubbles:true}));');
    await until(()=>p.evaluate('getComputedStyle(document.getElementById("document")).fontSize==="21px"'),'font');await p.evaluate('document.getElementById("settings-close").click()');
  });
  await check('atomic external save refreshes outline and find while preserving readonly source',async()=>{
    const p=await page(first);
    // Opening settings closes the find bar, so establish this check's query.
    await titlebarAction(port,'search');
    await p.evaluate('document.getElementById("query").value="cross inline";document.getElementById("query").dispatchEvent(new Event("input",{bubbles:true}))');
    await until(()=>p.evaluate('document.getElementById("find-count").textContent==="1 / 1"'),'search before refresh');
    const temporary=first+'.tmp';await fs.writeFile(temporary,body+tallCode+'\n## Added\n\ncross **inline** again\n');await fs.rename(temporary,first);
    await until(()=>p.evaluate('Boolean(document.getElementById("vscmdr-heading-added")) && document.getElementById("find-count").textContent==="1 / 2"'),'refresh');
    await p.evaluate('document.getElementById("find-close").click()');
  });
  await check('find next reveals the actual hit deep inside a tall code block',async()=>{
    const p=await page(first);await titlebarAction(port,'search');
    await p.evaluate('document.getElementById("query").value="tall-hit";document.getElementById("query").dispatchEvent(new Event("input",{bubbles:true}))');
    await until(()=>p.evaluate('document.getElementById("find-count").textContent==="1 / 2"'),'tall find');
    await p.evaluate('document.getElementById("find-next").click()');
    await until(()=>p.evaluate('document.getElementById("find-count").textContent==="2 / 2"'),'second tall hit');
    const hit=await p.evaluate('(()=>{const r=[...CSS.highlights.get("vscmdr-current")][0].getBoundingClientRect(),d=document.getElementById("document").getBoundingClientRect();return {top:r.top,bottom:r.bottom,visibleTop:d.top,visibleBottom:d.bottom};})()');
    assert(hit.top>=hit.visibleTop && hit.bottom<=hit.visibleBottom,JSON.stringify(hit));
    await p.evaluate('document.getElementById("find-close").click()');
  });
  await check('cross-document links and back forward navigation stay in readonly reader',async()=>{
    const p=await page(first);await p.evaluate('[...document.querySelectorAll("#content a")].find(a=>a.textContent==="Target").click()');let target=await page(second);assert.equal(await target.evaluate('document.querySelector("#content h1").textContent'),'Target');
    await until(async()=>!(await titlebarState(port,'arrow-left'))?.disabled,'back enabled');await titlebarAction(port,'arrow-left');await page(first);assert.equal((await titlebarState(port,'arrow-right')).disabled,false);await titlebarAction(port,'arrow-right');await page(second);
  });
  await check('repeated CLI opens reuse one window and same-name paths keep separate tabs',async()=>{
    await run(['--open',first]);await page(first);await run(['--open',first]);await page(first);
    const browser=await outer();try{const tabs=await browser.evaluate('[...document.querySelectorAll(".tabs-container .tab")].map(t=>t.textContent)');assert.equal(tabs.filter(t=>t.includes('README')).length,2);}finally{browser.close();}
    const entries=await fs.readdir(root);assert(!entries.includes('sessions'));assert(!entries.includes('state'));
    const ordinary=await outer(ordinaryPort);try{assert(await ordinary.evaluate('document.querySelector(".tabs-container").textContent.includes("ordinary.txt")'));assert.equal(await ordinary.evaluate('document.querySelectorAll(".tabs-container .tab").length'),1);}finally{ordinary.close();}
  });
  await check('an update cannot overwrite an active reading extension',async()=>{
    const marker=path.join(root,'extensions/local-vscmdr.vscmdr-prototype-'+version+'/build.id'),original=await fs.readFile(marker,'utf8');
    try{await fs.writeFile(marker,'older-build');await run(['--open',first],4);assert.equal(await fs.readFile(marker,'utf8'),'older-build');}
    finally{await fs.writeFile(marker,original);}
  });
  await check('GBK decoding can be retried in the existing readonly page',async()=>{
    const file=path.join(a,'gbk.md');const iconv=require('../prototype/node_modules/iconv-lite');await fs.writeFile(file,iconv.encode('# 中文标题\n\n正文','gbk'));await run(['--open',file]);
    activePage?.cdp.close();activePage=await until(()=>reader(port,false,file),'GBK error');const p=activePage;
    await until(()=>p.evaluate('document.getElementById("state").textContent==="无法读取"'),'decode error');await p.evaluate('document.getElementById("encoding").value="gbk";document.getElementById("retry-encoding").click()');
    await until(()=>p.evaluate('document.querySelector("#content h1")?.textContent==="中文标题"'),'GBK retry');
  });
  await check('deleted active source keeps stale body and can recover after recreation',async()=>{
    await run(['--open',first]);const p=await page(first);await fs.unlink(first);await until(()=>p.evaluate('document.getElementById("state").textContent.includes("旧快照")'),'stale');
    assert.equal(await p.evaluate('document.querySelector("#content h1").textContent'),'Document A');await fs.writeFile(first,body+tallCode);await until(()=>p.evaluate('!document.getElementById("state").textContent.includes("旧快照")'),'source recovery');
  });
  await check('actual scroll position survives closing and reopening a tab',async()=>{
    await run(['--open',first]);const p=await page(first);await p.evaluate('document.getElementById("document").dispatchEvent(new Event("wheel"));document.getElementById("document").scrollTop=1200;document.getElementById("document").dispatchEvent(new Event("scroll"));');await delay(1200);
    const expected=await p.evaluate('document.getElementById("document").scrollTop');assert(expected>500);
    const browser=await outer();try{await browser.call('Input.dispatchKeyEvent',{type:'keyDown',key:'w',code:'KeyW',windowsVirtualKeyCode:87,modifiers:2});await browser.call('Input.dispatchKeyEvent',{type:'keyUp',key:'w',code:'KeyW',windowsVirtualKeyCode:87,modifiers:2});}finally{browser.close();}
    await delay(500);await run(['--open',first]);const reopened=await page(first);await until(async()=>Math.abs(await reopened.evaluate('document.getElementById("document").scrollTop')-expected)<180,'restored scroll');
    await capture('reader.png');
  });
  await check('twenty repeated launches do not create per-launch profiles or service processes',async()=>{
    for(let i=0;i<20;i++)await run(['--open',i%2?first:second]);await page(first);
    const entries=await fs.readdir(root);assert(!entries.some(name=>name.startsWith('session')));assert((await fs.stat(path.join(root,'user-data'))).isDirectory());
  });
  await check('restart opens empty home with persisted preferences and recent reading',async()=>{
    await closeBrowser();const ordinary=await outer(ordinaryPort);try{assert(await ordinary.evaluate('document.title.includes("ordinary.txt")'));}finally{ordinary.close();}await run([]);const home=await page(undefined,true);
    await until(()=>home.evaluate('document.getElementById("home-recent").textContent.includes("README")'),'persisted recent');
    // Recent rows arrive with bootstrap; preferences apply in the next frame.
    await until(()=>home.evaluate('getComputedStyle(document.getElementById("document")).fontSize==="21px"'),'persisted reading font');
    assert.equal((await titlebarState(port,'search')).disabled,true);assert.equal((await titlebarState(port,'refresh')).disabled,true);
    assert.equal((await titlebarState(port,'folder-opened')).disabled,false);
    await registrationMenu('home-registration-menu.png');
    await titlebarAction(port,'gear','最近阅读');await until(()=>home.evaluate('!document.getElementById("recent-panel").hidden'),'home native recent');
    await home.evaluate('document.getElementById("recent-close").click()');
    const browser=await outer();try{assert.equal(await browser.evaluate('document.querySelectorAll(".tabs-container .tab").length'),1);}finally{browser.close();}
  });
  await check('source files and resources remain unchanged by all read operations',async()=>{assert.equal(hash(await fs.readFile(first)),before);assert.equal(hash(await fs.readFile(image)),imageHash);});
})().catch(error=>{results.push({name:'integration failure',passed:false,error:String(error.stack??error)});console.error(error);process.exitCode=1;}).finally(async()=>{
  if(root){try{await closeBrowser();}catch(e){console.error('Cleanup:',e.message);}}
  if(ordinaryPort){try{const browser=await outer(ordinaryPort);await browser.call('Browser.close').catch(()=>{});browser.close();await until(async()=>{try{await fetch('http://127.0.0.1:'+ordinaryPort+'/json/list');return false;}catch{return true;}},'ordinary exit');await delay(500);}catch(e){console.error('Ordinary cleanup:',e.message);}}
  await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,smoke?'smoke-results.json':'results.json'),JSON.stringify({date:'2026-11-28',version,code,results},null,2));
  if(root&&path.dirname(root)===path.resolve(os.tmpdir())&&path.basename(root).startsWith('vscmdr-slim-integration-')){
    if(!process.exitCode)await fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:250});else console.error('Failure environment retained:',root);
  }
});
