import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
const root = path.resolve(process.argv[2]);
const language = JSON.parse(await readFile(new URL('./language-pack.lock.json', import.meta.url), 'utf8'));
const directories = (await readdir(path.join(root,'extensions'), {withFileTypes:true})).filter(item=>item.isDirectory());
const readers = directories.filter(item => item.name.startsWith('local-vscmdr.vscmdr-prototype-'));
if(directories.length!==2 || readers.length!==1 || !directories.some(item=>item.name===language.directory))throw new Error('Expected one reader and the official Chinese language pack');
const pkg = JSON.parse(await readFile(path.join(root, 'extensions', readers[0].name, 'package.json'), 'utf8'));
const prefix = 'extensions/' + pkg.publisher + '.' + pkg.name + '-' + pkg.version + '/';
const allowed = new Set(['VscMdr.exe','USAGE.md','THIRD-PARTY-NOTICES.txt','defaults/settings.json','defaults/language-pack.id','defaults/languagepacks.template.json',
  ...language.files.map(file=>'extensions/'+language.directory+'/'+file),
  ...['package.json','build.id','dist/extension.cjs','dist/render-worker.cjs','dist/webview/main.js','dist/webview/reader.css','dist/webview/code-light.css','dist/webview/code-dark.css','dist/webview/markdown.svg','icons/markdown.svg','icons/vscmdr-icon-theme.json'].map(p=>prefix+p)]);
const assets = [];
async function walk(folder) {
  for (const item of await readdir(folder,{withFileTypes:true})) {
    const file=path.join(folder,item.name),relative=path.relative(root,file).replaceAll('\\','/');
    if(item.isSymbolicLink())throw new Error('Link in release: '+relative);
    if(item.isDirectory())await walk(file);
    else if(relative!=='release.json') {
      if(!allowed.delete(relative))throw new Error('Unexpected release asset: '+relative);
      const data=await readFile(file);assets.push({path:relative,length:data.length,sha256:createHash('sha256').update(data).digest('hex')});
    }
  }
}
await walk(root);if(allowed.size)throw new Error('Missing release assets: '+[...allowed].join(', '));
const exe=await readFile(path.join(root,'VscMdr.exe')),pe=exe.readUInt32LE(60),opt=pe+24;
if(exe.toString('ascii',pe,pe+4)!=='PE\0\0'||exe.readUInt16LE(opt)!==0x20b)throw new Error('Expected native x64 PE');
if(exe.readUInt32LE(opt+112+14*8))throw new Error('Managed executable is not allowed');
const sections=pe+24+exe.readUInt16LE(pe+20),count=exe.readUInt16LE(pe+6);
function offset(rva){for(let i=0;i<count;i++){const s=sections+i*40,start=exe.readUInt32LE(s+12),size=Math.max(exe.readUInt32LE(s+8),exe.readUInt32LE(s+16));if(rva>=start&&rva<start+size)return rva-start+exe.readUInt32LE(s+20);}throw new Error('Invalid PE RVA');}
const resourceBase = offset(exe.readUInt32LE(opt + 112 + 2 * 8));
function resourceEntries(relative) {
  const directory = resourceBase + relative;
  return Array.from({length:exe.readUInt16LE(directory+12)+exe.readUInt16LE(directory+14)}, (_,i)=>{
    const item=directory+16+i*8;return {id:exe.readUInt32LE(item),value:exe.readUInt32LE(item+4)};
  });
}
const iconType = resourceEntries(0).find(entry=>entry.id===14);
if(!iconType)throw new Error('Missing native application and document icons');
const iconGroups = resourceEntries(iconType.value & 0x7fffffff).map(group=>{
  const language=resourceEntries(group.value & 0x7fffffff)[0];
  const data=resourceBase+language.value, start=offset(exe.readUInt32LE(data));
  const sizes=Array.from({length:exe.readUInt16LE(start+4)},(_,i)=>exe[start+6+i*14]||256);
  if(![16,24,32,48,64,128,256].every(size=>sizes.includes(size)))throw new Error('Incomplete native icon sizes');
  return {id:group.id,sizes};
});
if(iconGroups.length!==2||iconGroups[0].id!==100||iconGroups[1].id!==101)throw new Error('Unexpected native icon group order');
const imports=[];let table=offset(exe.readUInt32LE(opt+120));
for(let i=0;i<256&&exe.readUInt32LE(table+12);i++,table+=20){const p=offset(exe.readUInt32LE(table+12));imports.push(exe.toString('ascii',p,exe.indexOf(0,p)));}
const system=new Set(['kernel32.dll','user32.dll','shell32.dll','ole32.dll','oleaut32.dll','advapi32.dll','comdlg32.dll','version.dll','gdi32.dll','ntdll.dll','bcrypt.dll']);
for(const dll of imports)if(!system.has(dll.toLowerCase())&&!/^api-ms-win-/i.test(dll))throw new Error('Unexpected launcher runtime dependency: '+dll);
const data={product:'VscMdr',version:pkg.version,runtime:'win-x64',minimumCode:'1.148.0',mode:'single-window',locale:'zh-cn',languagePack:{id:language.id,bundledVersion:language.version,autoUpdate:true},math:false,mermaid:false,bundledRuntime:false,sizeLimit:null,iconGroups,imports,assets};
if(process.argv.includes('--write'))await writeFile(path.join(root,'release.json'),JSON.stringify(data,null,2)+'\n');
else {const previous=JSON.parse(await readFile(path.join(root,'release.json'),'utf8'));if(JSON.stringify(previous.assets)!==JSON.stringify(assets))throw new Error('Release manifest does not match asset hashes');}
const bytes=assets.reduce((n,a)=>n+a.length,0)+(await stat(path.join(root,'release.json'))).size;
console.log(JSON.stringify({files:assets.length+1,bytes,MiB:+(bytes/1048576).toFixed(3),sizeLimit:null,imports}));
