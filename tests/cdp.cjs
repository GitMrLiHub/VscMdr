const fs = require('node:fs/promises');
class Cdp {
  constructor(url, timeoutMs = 10000) {
    this.timeoutMs = timeoutMs;
    this.ws = new WebSocket(url); this.pending = new Map(); this.events = []; this.contexts = new Map(); this.sequence = 0;
    this.ready = new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{reject(new Error('CDP connection timed out'));this.ws.close();},5000);
      this.ws.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});
      this.ws.addEventListener('error',error=>{clearTimeout(timer);reject(error);},{once:true});
      this.ws.addEventListener('close',()=>{clearTimeout(timer);reject(new Error('CDP closed before connection'));},{once:true});
    });
    // A probe may be discarded while its socket is still connecting. Callers
    // still receive the original rejection when awaiting ready/call.
    void this.ready.catch(()=>undefined);
    this.ws.addEventListener('close',()=>{for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error('CDP disconnected'));}this.pending.clear();});
    this.ws.addEventListener('message', event=>{
      const message=JSON.parse(event.data);
      if(message.id){const p=this.pending.get(message.id);if(p){clearTimeout(p.timer);this.pending.delete(message.id);message.error?p.reject(new Error(message.error.message)):p.resolve(message.result);}}
      else {
        this.events.push(message);
        if(message.method==='Runtime.executionContextCreated')this.contexts.set(message.params.context.id,message.params.context);
        if(message.method==='Runtime.executionContextDestroyed')this.contexts.delete(message.params.executionContextId);
      }
    });
  }
  async call(method,params={}) {
    await this.ready; const id=++this.sequence;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('CDP timeout: '+method));},this.timeoutMs);
      this.pending.set(id,{resolve,reject,timer});this.ws.send(JSON.stringify({id,method,params}));
    });
  }
  async evaluate(expression,contextId) {
    const reply=await this.call('Runtime.evaluate',{expression,contextId,returnByValue:true,awaitPromise:true,userGesture:true});
    if(reply.exceptionDetails)throw new Error(reply.exceptionDetails.exception?.description??reply.exceptionDetails.text);
    return reply.result.value;
  }
  close(){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(new Error('CDP closed'));}this.pending.clear();this.ws.close();}
}
async function reader(port, home=false, filename, probeTimeoutMs=10000) {
  const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const candidates=[];
  for(const target of targets.filter(t=>t.type==='iframe')){
    const cdp=new Cdp(target.webSocketDebuggerUrl,probeTimeoutMs);
    try{
      await cdp.call('Runtime.enable');
      await new Promise(r=>setTimeout(r,50));
      for(const id of cdp.contexts.keys()){
        const expression='Boolean(document.body?.dataset.token && document.getElementById("content") && document.body.dataset.home === "'+String(home)+'" && document.body.dataset.active !== "false"'+(filename?' && document.getElementById("path")?.textContent === '+JSON.stringify(filename):'')+')';
        const match=await cdp.evaluate(expression,id).catch(()=>false);
        if(match)candidates.push({cdp,contextId:id,started:await cdp.evaluate('Number(document.body.dataset.pageStartedAt)||0',id),evaluate:expression=>cdp.evaluate(expression,id)});
      }
    }catch{/* Hidden Webviews may be destroyed between discovery and attach. */}
    if(!candidates.some(candidate=>candidate.cdp===cdp))cdp.close();
  }
  if(candidates.length){candidates.sort((a,b)=>b.started-a.started);const selected=candidates[0];selected.cdp.timeoutMs=10000;for(const candidate of candidates)if(candidate.cdp!==selected.cdp)candidate.cdp.close();return selected;}
  throw new Error('Reader page not found on '+port);
}
async function workbench(port) {
  const targets=await(await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  const target=targets.find(t=>t.type==='page');
  if(!target)throw new Error('Workbench not found on '+port);
  return new Cdp(target.webSocketDebuggerUrl);
}
async function closeWorkbench(port) {
  let cdp, pid;
  try {
    const version=await(await fetch('http://127.0.0.1:'+port+'/json/version')).json();
    cdp=new Cdp(version.webSocketDebuggerUrl);
    pid=(await cdp.call('SystemInfo.getProcessInfo')).processInfo.find(p=>p.type==='browser')?.id;
    await cdp.call('Browser.close').catch(()=>{});
  } finally { cdp?.close(); }
  if(pid){
    const deadline=Date.now()+30000;
    while(true){
      try{process.kill(pid,0);}catch{return;}
      if(Date.now()>deadline)throw new Error('VS Code main process did not exit: '+pid);
      await new Promise(resolve=>setTimeout(resolve,100));
    }
  }
}
async function titlebarState(port, icon) {
  const cdp=await workbench(port);
  try{return await cdp.evaluate('(()=>{const e=document.querySelector('+JSON.stringify('.part.titlebar .action-label.codicon-'+icon)+');return e?{label:e.getAttribute("aria-label"),disabled:e.getAttribute("aria-disabled")==="true",visible:e.getBoundingClientRect().width>0,glyph:getComputedStyle(e,"::before").content}:null})()');}
  finally{cdp.close();}
}
async function titlebarAction(port, icon, menuLabel) {
  const cdp=await workbench(port);
  await cdp.call('Page.bringToFront');
  async function click(expression, kind='click'){
    // Dispatch on the actual native workbench element. Windows caption hit
    // testing can otherwise target stale compositor coordinates in background.
    await cdp.evaluate('(()=>{const e='+expression+';if(!e||e.getAttribute("aria-disabled")==="true")throw new Error("Missing or disabled native action");const r=e.getBoundingClientRect();if(!r.width||!r.height)throw new Error("Native action is not visible");'+(kind==='click'?'e.click();':'e.dispatchEvent(new MouseEvent('+JSON.stringify(kind)+',{bubbles:true,button:0,clientX:r.x+r.width/2,clientY:r.y+r.height/2}));')+'})()');
  }
  try{
    await click('document.querySelector('+JSON.stringify('.part.titlebar .action-label.codicon-'+icon)+')',menuLabel?'mousedown':'click');
    if(menuLabel){
      const expression='[...document.querySelectorAll(".monaco-menu .action-label")].find(e=>e.textContent==='+JSON.stringify('VscMdR: '+menuLabel)+')';
      const deadline=Date.now()+5000;
      while(!await cdp.evaluate('Boolean('+expression+')')){if(Date.now()>deadline)throw new Error('Native reading menu did not open: '+JSON.stringify(await cdp.evaluate('[...document.querySelectorAll(".monaco-menu .action-label")].map(e=>e.textContent)')));await new Promise(r=>setTimeout(r,50));}
      // VS Code intentionally delays enabling menu mouseup handlers by 100 ms.
      await new Promise(r=>setTimeout(r,160));
      await click(expression,'mouseup');
    }
  }finally{cdp.close();}
}
module.exports={Cdp,reader,workbench,titlebarAction,titlebarState,closeWorkbench};
