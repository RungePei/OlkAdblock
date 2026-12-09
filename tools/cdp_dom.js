const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
function conn(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url);let id=0;const pend=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};ws.onopen=()=>resolve({ws,send:(method,params={},to=20000)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+method))}},to)})});ws.onerror=()=>reject(new Error('ws err'));})}
const DUMP=String.raw`(()=>{
  const out=[];
  const vis=e=>{const s=getComputedStyle(e);return s.display!=='none'&&s.visibility!=='hidden'&&e.offsetHeight>0};
  const lab=e=>((e.getAttribute&&(e.getAttribute('aria-label')||e.getAttribute('title')))||e.innerText||e.textContent||'').replace(/\s+/g,' ').trim().slice(0,60);
  const all=document.querySelectorAll('[role="button"],button,[aria-label]');
  const seen=new Set();
  for(const e of all){
    const r=e.getBoundingClientRect(); if(r.top>220||r.height<14||r.height>70||r.width<10) continue;
    const L=lab(e); if(!L) continue;
    const key=L+'@'+Math.round(r.top)+','+Math.round(r.left);
    if(seen.has(key))continue; seen.add(key);
    out.push({L,tag:e.tagName,y:Math.round(r.top),x:Math.round(r.left),w:Math.round(r.width),h:Math.round(r.height),vis:vis(e),cls:(e.className&&e.className.toString().slice(0,50))});
  }
  // text matches anywhere
  const hits=[];
  for(const e of document.querySelectorAll('*')){
    if(e.children.length>3) continue;
    const t=(e.textContent||'').replace(/\s+/g,'');
    if(/购买Microsoft365|购买365|Copilot|新版Outlook|新Outlook|NewOutlook|试用新版/i.test(t) && t.length<40){
      const r=e.getBoundingClientRect();
      hits.push({t:t.slice(0,40),tag:e.tagName,y:Math.round(r.top),x:Math.round(r.left),vis:vis(e),cls:(e.className&&e.className.toString().slice(0,40))});
    }
  }
  return JSON.stringify({buttons:out,hits:hits.slice(0,40)},null,1);
})()`;
(async()=>{
  const ver=await getJSON('/json/version');
  const list=await getJSON('/json/list');
  const page=list.find(t=>t.type==='page'&&/outlook\.office/.test(t.url||''));
  try{const b=await conn(ver.webSocketDebuggerUrl);const w=await b.send('Browser.getWindowForTarget',{targetId:page.id});await b.send('Browser.setWindowBounds',{windowId:w.windowId,bounds:{windowState:'normal'}});await b.send('Browser.setWindowBounds',{windowId:w.windowId,bounds:{windowState:'normal',left:40,top:30,width:1560,height:940}});b.ws.close();}catch(e){console.log('win',e.message)}
  await new Promise(r=>setTimeout(r,2000));
  const c=await conn(page.webSocketDebuggerUrl);await c.send('Runtime.enable');
  const r=await c.send('Runtime.evaluate',{expression:DUMP,returnByValue:true});
  console.log(r.result.value);c.ws.close();process.exit(0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
