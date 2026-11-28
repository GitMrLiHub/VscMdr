const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const iconv=require('iconv-lite');
const core=require('../dist/core.cjs');
const worker=path.resolve(__dirname,'../dist/render-worker.cjs');

async function temporary(t){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'vscmdr-reading-'));
 t.after(async()=>{const relative=path.relative(os.tmpdir(),root);assert(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));await fs.rm(root,{recursive:true,force:true});});
 return root;
}
test('outline preserves skipped levels without inventing headings',()=>{
 const headings=[{id:'a',text:'A',level:1},{id:'b',text:'B',level:4},{id:'c',text:'C',level:2},{id:'d',text:'D',level:1}];
 const tree=core.outlineTree(headings);
 assert.deepEqual(tree.map(n=>n.heading.id),['a','d']);
 assert.deepEqual(tree[0].children.map(n=>n.heading.id),['b','c']);
});
test('find treats regex metacharacters as literal text and returns UTF-16 offsets',()=>{
 assert.deepEqual(core.literalMatches('x [a].* y [a].*','[a].*'),[{start:2,end:7},{start:10,end:15}]);
 assert.deepEqual(core.literalMatches('😀中文😀中文','中文'),[{start:2,end:4},{start:6,end:8}]);
 assert.equal(core.literalMatches('Code code','CODE',false).length,2);
 assert.equal(core.literalMatches('Code code','Code',true).length,1);
});
test('find caps abundant matches and ignores empty queries',()=>{
 assert.equal(core.literalMatches('x'.repeat(6000),'x').length,5000);
 assert.deepEqual(core.literalMatches('anything',''),[]);
});
test('preferences validate fields, finite bounds and CSS injection',()=>{
 assert.deepEqual(core.validatePreferences({fontSizePx:20,theme:'dark',outlineExpandDepth:3}),{fontSizePx:20,theme:'dark',outlineExpandDepth:3});
 for(const value of [{fontSizePx:NaN},{fontSizePx:999},{fontFamily:'x; background:url(https://example.com)'},{save:true},{outlineFollow:'true'}])assert.throws(()=>core.validatePreferences(value));
});

test('enum preferences and host messages reject arrays that coerce to valid strings',()=>{
 assert.throws(()=>core.validatePreferences({theme:['dark']}));
 assert.equal(core.isClientMessage({type:'encoding',encoding:['gbk']}),false);
 assert.equal(core.isClientMessage({type:'action',action:['allowLarge']}),false);
});
test('positions reject invalid ratios, sequence and source offsets',()=>{
 const valid={sequence:3,progressRatio:.5,blockOffsetRatio:.2,sourceLine:12};
 assert(core.validPosition(valid));
 assert(!core.validPosition({...valid,progressRatio:Infinity}));
 assert(!core.validPosition({...valid,sourceLine:-1}));
 assert(!core.validPosition({...valid,sequence:2.5}));
});
test('GBK selection reads Chinese without changing source bytes',async t=>{
 const root=await temporary(t),file=path.join(root,'gbk.md'),bytes=iconv.encode('# 中文文档','gbk');
 await fs.writeFile(file,bytes);
 await assert.rejects(core.readMarkdownDetailed(file),/UTF-8/);
 const result=await core.readMarkdownDetailed(file,undefined,'gbk');
 assert.equal(result.text,'# 中文文档');assert.equal(result.encoding,'gbk');
 assert.deepEqual(await fs.readFile(file),bytes);
});
test('GB18030 selection supports actual four-byte characters',async t=>{
 const root=await temporary(t),file=path.join(root,'gb18030.md'),text='# 中文 𠀀';
 const bytes=iconv.encode(text,'gb18030');await fs.writeFile(file,bytes);
 assert.equal((await core.readMarkdownDetailed(file,undefined,'gb18030')).text,text);
 assert.deepEqual(await fs.readFile(file),bytes);
});
test('tasks are rendered as inert checked and unchecked indicators',async()=>{
 const result=await core.renderMarkdown(worker,'- [x] finished\n- [ ] pending\n');
 assert.match(result.html,/aria-checked="true"/);assert.match(result.html,/aria-checked="false"/);
 assert.doesNotMatch(result.html,/<input/);
});
test('safe HTML cannot forge host actions or execute resource protocols',async()=>{
 const result=await core.renderMarkdown(worker,'<p><a href="javascript:alert(1)" data-copy-id="0">bad</a><img src="image.png" onerror="alert(1)" data-resource-id="900"></p>');
 assert.doesNotMatch(result.html,/onerror=|href="javascript:|data-copy-id="0"|data-resource-id="900"/);
 assert.equal(result.images.length,1);assert.equal(result.images[0].href,'image.png');
});
test('simple semantic inline HTML keeps correct content nesting',async()=>{
 const result=await core.renderMarkdown(worker,'Press <kbd>Ctrl</kbd> and H<sub>2</sub>O.');
 assert.match(result.html,/<kbd>Ctrl<\/kbd>/);assert.match(result.html,/H<sub>2<\/sub>O/);
});

test('safe inline HTML links retain their clickable label and semantic formatting',async()=>{
 const result=await core.renderMarkdown(worker,'Text <a href="target.md">Go <b>bold</b></a> and <i>italic</i>.');
 assert.match(result.html,/<a href="#" data-link-id="0">Go <b>bold<\/b><\/a>/);
 assert.match(result.html,/<i>italic<\/i>/);assert.deepEqual(result.links,['target.md']);
 const unsafe=await core.renderMarkdown(worker,'Text <a href="javascript:alert(1)">unsafe</a>.');
 assert.doesNotMatch(unsafe.html,/href="javascript:/);assert.equal(unsafe.links.length,0);
});
test('balanced fragments and block IDs remain stable when preceding content is inserted',async()=>{
 const before=await core.renderMarkdown(worker,'# First\n\nStable paragraph.\n\n~~~text\ncopy\n~~~');
 const after=await core.renderMarkdown(worker,'Inserted introduction.\n\n# First\n\nStable paragraph.\n\n~~~text\ncopy\n~~~');
 const a=before.blocks.find(b=>b.text==='Stable paragraph.'),b=after.blocks.find(b=>b.text==='Stable paragraph.');
 assert.equal(a.id,b.id);assert(b.line>a.line);
 assert(before.fragments.every(html=>html.startsWith('<section ')&&html.endsWith('</section>')));
 assert.equal(before.codeBlocks.length,1);
});
function memoryStorage(initial) {
 const map=new Map(initial===undefined?[]:[['readingState.v1',initial]]);
 return {get:key=>structuredClone(map.get(key)),async update(key,value){map.set(key,structuredClone(value));}};
}
test('invalid persisted state is reported and preserved instead of overwritten',async()=>{
 const original={version:99,invalid:true},storage=memoryStorage(original),errors=[];
 const state=new core.ReadingState(storage,e=>errors.push(e));await state.load();state.patch({theme:'dark'});
 await assert.rejects(state.flush());assert.deepEqual(storage.get('readingState.v1'),original);assert(errors.length);
});
test('VS Code state preserves preferences, recent, closed, encoding and positions across activation',async t=>{
 const root=await temporary(t),file=path.join(root,'document.md'),storage=memoryStorage(),store=new core.ReadingState(storage);
 await store.load();store.patch({fontSizePx:21});store.read(file);store.setEncoding(file,'gbk');
 const position={sequence:4,progressRatio:.6,blockOffsetRatio:.2};
 store.savePosition(file,position);store.close(file,position);await store.flush();
 const restored=new core.ReadingState(storage);await restored.load();
 assert.equal(restored.snapshot().preferences.fontSizePx,21);assert.equal(restored.snapshot().recent[0].path,file);
 assert.equal(restored.position(file).progressRatio,.6);assert.equal(restored.snapshot().closed.length,1);assert.equal(restored.encoding(file),'gbk');
});
test('state bounds old positions and retries a failed persistence write',async t=>{
 const root=await temporary(t),storage=memoryStorage(),store=new core.ReadingState(storage);await store.load();
 for(let i=0;i<550;i++)store.savePosition(path.join(root,i+'.md'),{sequence:i,progressRatio:.5,blockOffsetRatio:0});
 const save=storage.update;let fail=true;storage.update=async(...args)=>{if(fail){fail=false;throw new Error('disk failure');}return save(...args);};
 await assert.rejects(store.flush(),/disk failure/);await store.flush();const data=storage.get('readingState.v1');assert.equal(Object.keys(data.positions).length,500);
 const restored=new core.ReadingState(storage);await restored.load();assert.equal(restored.position(path.join(root,'549.md')).sequence,549);
});

test('very long recent paths cannot make reading state permanently unwritable',async()=>{
 const storage=memoryStorage(),state=new core.ReadingState(storage);await state.load();let last;
 for(let i=0;i<100;i++){last=path.resolve('a'.repeat(240).concat(path.sep).repeat(85),i+'.md');state.read(last);}
 state.savePosition(last,{sequence:1,progressRatio:.7,blockOffsetRatio:0});await state.flush();
 const data=storage.get('readingState.v1');assert(Buffer.byteLength(JSON.stringify(data))<=2*1024*1024);
 assert.equal(data.recent[0].path,last);assert.equal(data.positions[last].progressRatio,.7);
});

test('inconsistent recently closed identifiers preserve the damaged saved state',async()=>{
 const storage=memoryStorage(),state=new core.ReadingState(storage);await state.load();state.close(path.resolve('sample.md'));await state.flush();
 const data=storage.get('readingState.v1');data.sequence=0;await storage.update('readingState.v1',data);
 const errors=[],restored=new core.ReadingState(storage,error=>errors.push(error));await restored.load();
 await assert.rejects(restored.flush());assert(errors.length);assert.deepEqual(storage.get('readingState.v1'),data);
});
