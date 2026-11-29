const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const crypto = require('node:crypto');
const { reader, Cdp, titlebarAction, closeWorkbench } = require('./cdp.cjs');
const runFile = promisify(execFile);
const project = path.resolve(__dirname,'..');
const version = require('../prototype/package.json').version;
const exe = path.join(project,'dist','VscMdR-'+version+'-win-x64','VscMdR.exe');
const evidence = path.resolve(process.env.VSCMDR_TEST_EVIDENCE ?? path.join(project, 'docs/verification/audit-20261128/portable'));
const results = [], browsers = new Set();
let root, code, sourceCode, activePage;
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn, label, timeout=30000) {
  const end=Date.now()+timeout;let error;
  while(Date.now()<end){try{const result=await fn();if(result)return result;}catch(e){error=e;}await delay(150);}
  throw new Error('Timed out: '+label+(error?'; '+error.message:''));
}
async function check(name,fn){await fn();results.push({name,passed:true});console.log('PASS '+name);}
function cleanEnvironment(){const env={...process.env};for(const key of Object.keys(env))if(key.startsWith('VSCODE_')||key.startsWith('VSCMDR_')||key==='ELECTRON_RUN_AS_NODE')delete env[key];return env;}
async function browser(port){const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();return new Cdp(targets.find(t=>t.type==='page').webSocketDebuggerUrl);}
async function close(port){
  activePage?.cdp.close();activePage=undefined;
  await closeWorkbench(port).catch(()=>{});
  await until(async()=>{try{await fetch('http://127.0.0.1:'+port+'/json/list');return false;}catch{return true;}},'browser exit');
  browsers.delete(port);await delay(1200);
}
async function page(port,filename,home=false){
  activePage?.cdp.close();const outer=await until(()=>browser(port),'workbench');try{await outer.call('Page.bringToFront');}finally{outer.close();}activePage=await until(()=>reader(port,home,filename),'reader '+filename);
  if(!home)await until(()=>activePage.evaluate('document.querySelector("#content h1")?.textContent==="Isolated Markdown"'),'render');
  return activePage;
}
// A private hardlink mirror avoids redistributing/downloading another runtime.
// Its adjacent data directory is a test fixture; the installed source is not changed.
async function mirror(source,target,top=true){
  await fs.mkdir(target,{recursive:true});
  for(const entry of await fs.readdir(source,{withFileTypes:true})){
    if(top&&entry.name.toLowerCase()==='data')continue;
    const from=path.join(source,entry.name),to=path.join(target,entry.name);
    if(entry.isSymbolicLink())throw new Error('Runtime fixture must not contain links');
    if(entry.isDirectory())await mirror(from,to,false);
    else if(entry.isFile())await fs.link(from,to).catch(()=>fs.copyFile(from,to));
  }
}
async function snapshot(folder){
  const result=[];
  async function walk(dir){for(const entry of await fs.readdir(dir,{withFileTypes:true})){
    const file=path.join(dir,entry.name);if(entry.isDirectory())await walk(file);else if(entry.isFile()){const bytes=await fs.readFile(file);result.push({path:path.relative(folder,file),length:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')});}
  }}
  await walk(folder);return result.sort((a,b)=>a.path.localeCompare(b.path));
}
(async()=>{
  await fs.mkdir(evidence,{recursive:true});root=await fs.mkdtemp(path.join(os.tmpdir(),'vscmdr-portable-'));
  sourceCode=process.env.VSCMDR_TEST_CODE??path.join((await fs.readFile(path.join(project,'prototype/.audit/runtime-path.txt'),'utf8')).trim(),'Code.exe');
  const fixture=path.join(root,'Portable VS Code');await mirror(path.dirname(sourceCode),fixture);code=path.join(fixture,'Code.exe');
  const sourceData=path.join(fixture,'data'),originalSettings=path.join(sourceData,'user-data/User/settings.json');
  await fs.mkdir(path.dirname(originalSettings),{recursive:true});await fs.mkdir(path.join(sourceData,'extensions'),{recursive:true});
  await fs.writeFile(originalSettings,JSON.stringify({'window.title':'ORIGINAL_PORTABLE_DATA','telemetry.telemetryLevel':'off','update.mode':'none','extensions.autoUpdate':'off','files.hotExit':'off','window.restoreWindows':'none','workbench.startupEditor':'none'}));
  await fs.writeFile(path.join(sourceData,'original-sentinel.txt'),'Do not read or modify this portable profile.');
  const controlPort=30500+Math.floor(Math.random()*300),port=controlPort+400,migrationPort=controlPort+800;
  const text=path.join(root,'control.txt');await fs.writeFile(text,'Portable control');
  await check('control proves adjacent portable data overrides ordinary CLI directory options',async()=>{
    const child=spawn(code,['--user-data-dir',path.join(root,'ignored-user-data'),'--extensions-dir',path.join(root,'ignored-extensions'),'--remote-debugging-port='+controlPort,text],{env:cleanEnvironment(),windowsHide:true,stdio:'ignore'});child.unref();browsers.add(controlPort);
    await until(async()=>{const p=await browser(controlPort);try{return await p.evaluate('document.title.includes("ORIGINAL_PORTABLE_DATA")');}finally{p.close();}},'original portable control');
    assert(!await fs.stat(path.join(root,'ignored-user-data')).then(()=>true,()=>false));await close(controlPort);
  });
  const before=await snapshot(sourceData);const selected=path.join(root,'项目 数据','data'),document=path.join(root,'docs','中文 文件.md');
  await fs.mkdir(path.dirname(document),{recursive:true});await fs.writeFile(document,'# Isolated Markdown\n\n![Image](../image.png)\n\nActual local content.\n');
  await fs.writeFile(path.join(root,'image.png'),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0rUAAAAASUVORK5CYII=','base64'));
  const parentPortable=path.join(root,'parent-portable');await fs.mkdir(parentPortable);
  const baseEnv={...cleanEnvironment(),VSCMDR_TEST_MODE:'1',VSCMDR_TEST_ROOT:path.join(root,'wrong-root'),VSCODE_PORTABLE:parentPortable,ELECTRON_RUN_AS_NODE:'1'};
  async function run(args,debugPort=port){return runFile(exe,['--quiet',...args],{cwd:root,env:{...baseEnv,VSCMDR_TEST_PORT:String(debugPort)},windowsHide:true,timeout:20000});}
  await check('--data-dir redirects an actual portable build into the selected Unicode project directory',async()=>{
    await run(['--code',code,'--data-dir',path.relative(root,selected),'--open',document]);browsers.add(port);
    const p=await page(port,document);await until(()=>p.evaluate('document.querySelector("#content img")?.naturalWidth>0'),'image');
    assert((await fs.stat(path.join(selected,'user-data/User/settings.json'))).isFile());assert((await fs.stat(path.join(selected,'extensions','local-vscmdr.vscmdr-prototype-'+version))).isDirectory());
    assert(!await fs.stat(path.join(root,'wrong-root')).then(()=>true,()=>false));assert.deepEqual(await fs.readdir(parentPortable),[]);
    const outer=await browser(port);try{assert(!await outer.evaluate('document.title.includes("ORIGINAL_PORTABLE_DATA")'));}finally{outer.close();}
  });
  await check('custom directory keeps reading preferences and recent files across restart',async()=>{
    let p=await page(port,document);await titlebarAction(port,'gear','阅读设置');await until(()=>p.evaluate('!document.getElementById("settings").hidden'),'native settings');await p.evaluate('const input=document.querySelector("[name=fontSizePx]");input.value="19";input.dispatchEvent(new Event("change",{bubbles:true}));');
    await until(()=>p.evaluate('getComputedStyle(document.getElementById("document")).fontSize==="19px"'),'preference');await close(port);
    await run(['--data-dir',selected]);browsers.add(port);p=await page(port,undefined,true);
    await until(()=>p.evaluate('getComputedStyle(document.getElementById("document")).fontSize==="19px"'),'home preferences applied');
    await until(()=>p.evaluate('document.getElementById("home-recent").textContent.includes("中文 文件.md")'),'recent');await close(port);
  });
  await check('original adjacent data remains byte-for-byte unchanged during isolated launches',async()=>{
    const after=await snapshot(sourceData);assert.deepEqual(after,before);await fs.writeFile(path.join(evidence,'original-data-hashes.json'),JSON.stringify({unchanged:true,before,after},null,2));
  });
  await check('legacy VscMdR code-user-data is migrated without overwriting user settings',async()=>{
    const legacyRoot=path.join(root,'legacy-reader'),legacy=path.join(legacyRoot,'code-user-data');await fs.mkdir(path.join(legacy,'User'),{recursive:true});
    await fs.writeFile(path.join(legacy,'legacy-marker.txt'),'legacy state retained');await fs.writeFile(path.join(legacy,'User/settings.json'),JSON.stringify({'editor.fontSize':23,'telemetry.telemetryLevel':'off','window.restoreWindows':'none'}));
    await run(['--data-dir',legacyRoot,'--code',code,'--open',document],migrationPort);browsers.add(migrationPort);await page(migrationPort,document);
    assert.equal(await fs.readFile(path.join(legacyRoot,'user-data/legacy-marker.txt'),'utf8'),'legacy state retained');assert(!await fs.stat(legacy).then(()=>true,()=>false));
    assert.equal(JSON.parse(await fs.readFile(path.join(legacyRoot,'user-data/User/settings.json'),'utf8'))['editor.fontSize'],23);await close(migrationPort);
  });
  const oldExe=path.join(project,'dist/VscMdR-0.3.0-win-x64/VscMdR.exe');
  if(await fs.stat(oldExe).then(()=>true,()=>false)&&!await fs.stat(path.join(path.dirname(sourceCode),'data')).then(()=>true,()=>false)){
    await check('actual 0.3.0 reading preferences survive upgrade to redirected portable data',async()=>{
      const legacyRoot=path.join(root,'actual-v030-profile'),legacyPort=controlPort+1100;
      await runFile(oldExe,['--quiet','--code',sourceCode,'--open',document],{env:{...cleanEnvironment(),VSCMDR_TEST_MODE:'1',VSCMDR_TEST_ROOT:legacyRoot,VSCMDR_TEST_PORT:String(legacyPort)},windowsHide:true,timeout:20000});
      browsers.add(legacyPort);let p=await page(legacyPort,document);
      await p.evaluate('document.getElementById("settings-open").click();const input=document.querySelector("[name=fontSizePx]");input.value="22";input.dispatchEvent(new Event("change",{bubbles:true}));');
      await until(()=>p.evaluate('getComputedStyle(document.getElementById("document")).fontSize==="22px"'),'old preference');await close(legacyPort);
      await run(['--data-dir',legacyRoot,'--code',code,'--open',document],legacyPort);browsers.add(legacyPort);p=await page(legacyPort,document);
      await until(()=>p.evaluate('getComputedStyle(document.getElementById("document")).fontSize==="22px"'),'migrated preference');await close(legacyPort);
    });
  }
})().catch(error=>{console.error(error);results.push({name:'portable isolation failure',passed:false,error:String(error.stack??error)});process.exitCode=1;}).finally(async()=>{
  for(const port of [...browsers])try{await close(port);}catch(error){console.error('Cleanup',error.message);}
  await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'portable-results.json'),JSON.stringify({date:'2026-11-28',version,sourceCode,results},null,2));
  if(root&&path.dirname(root)===path.resolve(os.tmpdir())&&path.basename(root).startsWith('vscmdr-portable-')){
    if(!process.exitCode)await fs.rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:300});else console.error('Failed test fixture retained:',root);
  }
});
