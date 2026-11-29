const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {promisify}=require('node:util'),{execFile}=require('node:child_process');
const run=promisify(execFile),project=path.resolve(__dirname,'../..');
const version=require('../package.json').version;
const exe=path.join(project,'dist/VscMdR-'+version+'-win-x64/VscMdR.exe');
const windows=process.platform==='win32';
test('development launcher and packaging scripts parse in PowerShell',{skip:!windows},async()=>{
 for(const file of ['prototype/scripts/start.ps1','scripts/build-launcher.ps1','scripts/package.ps1']){
  await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',"$tokens=$null; $errors=$null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:VSCMDR_SCRIPT_CHECK,[ref]$tokens,[ref]$errors); if ($errors.Count) { $errors | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit 1 }"],{env:{...process.env,VSCMDR_SCRIPT_CHECK:path.join(project,file)},windowsHide:true});
 }
});
test('native launcher reports version and rejects directories and unsupported inputs before launching',{skip:!windows},async t=>{
 await fs.access(exe);
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'vscmdr-native-'));
 t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const env={...process.env,VSCMDR_TEST_MODE:'1',VSCMDR_TEST_ROOT:path.join(root,'profile')};
 assert.equal((await run(exe,['--quiet','--version'],{env,windowsHide:true})).stdout.trim(),version);
 const folder=path.join(root,'directory.md');await fs.mkdir(folder);
 for(const args of [['--new-window'],['--data-dir'],['--data-dir','--open'],['--set-default','--unregister-user'],['--set-default','--register-user'],['--set-default','--open'],['--set-default','--code',process.execPath],['--open',folder],['--open',path.join(root,'missing.md')],['--open','file:///C:/document.md'],['--open','\\\\server\\share\\a.md']]){
  await assert.rejects(run(exe,['--quiet',...args],{env,windowsHide:true}),e=>e.code===4||e.code===5);
 }
 await assert.rejects(fs.access(path.join(root,'profile')));
});
test('native launcher rejects unrelated Code.exe selection without GUI fallback',{skip:!windows},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'vscmdr-native-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 await assert.rejects(run(exe,['--quiet','--code',process.execPath],{env:{...process.env,VSCMDR_TEST_MODE:'1',VSCMDR_TEST_ROOT:root},windowsHide:true}),e=>e.code===4);
});
test('native launcher rejects a Markdown symlink whose real target has an unsupported suffix',{skip:!windows},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'vscmdr-native-link-'));
 t.after(async()=>{assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));assert(path.basename(root).startsWith('vscmdr-native-link-'));await fs.rm(root,{recursive:true,force:true});});
 const target=path.join(root,'source.txt'),link=path.join(root,'document.md');await fs.writeFile(target,'# Must remain read only');
 try { await fs.symlink(target,link,'file'); }
 catch(error) { if (error.code === 'EPERM' || error.code === 'EACCES') return t.skip('Creating a Windows file symlink requires a system privilege unavailable on this machine.'); throw error; }
 const env={...process.env,VSCMDR_TEST_MODE:'1',VSCMDR_TEST_ROOT:path.join(root,'profile')};
 // An unrelated executable prevents an older buggy launcher from opening any
 // GUI. Rejection must happen at file validation (5), before Code selection (4).
 await assert.rejects(run(exe,['--quiet','--code',process.execPath,'--open',link],{env,windowsHide:true}),e=>e.code===5 && /实际目标/.test(e.stderr));
 await assert.rejects(fs.access(path.join(root,'profile')));
 assert.equal(await fs.readFile(target,'utf8'),'# Must remain read only');
});
