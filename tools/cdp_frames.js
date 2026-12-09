const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
function conn(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url);let id=0;const pend=new Map();const evs=[];ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method)evs.push(m);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};ws.onopen=()=>resolve({ws,evs,send:(method,params={},to=20000)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+method))}},to)})});ws.onerror=()=>reject(new Error('ws'));})}
const EXPR=String.raw`(()=>{
 const ifs=[...document.querySelectorAll('iframe')].map(f=>{const r=f.getBoundingClientRect();return {src:(f.src||'').slice(0,80),x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}});
 const out=[];
 for(const e of document.querySelectorAll('body *')){
   const s=getComputedStyle(e); if(s.display==='none'||s.visibility==='hidden') continue;
   const r=e.getBoundingClientRect(); if(r.top<30||r.top>190||r.right<1380) continue;
   let bgimg=s.backgroundImage; let pbefore=getComputedStyle(e,'::before').content;
   const hasBg = bgimg && bgimg!=='none';
   const circleLike = (s.borderRadius&&parseFloat(s.borderRadius)>=8)||hasBg;
   if(!circleLike && r.width>200) continue;
   out.push({tag:e.tagName,cls:(e.className&&e.className.toString?e.className.toString():'').slice(0,50),aria:(e.getAttribute('aria-label')||'').slice(0,30),x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height),bgimg:hasBg?bgimg.slice(0,70):'',br:s.borderRadius,html:e.outerHTML.slice(0,200)});
 }
 return JSON.stringify({iframes:ifs, els:out},null,1);
})()`;
(async()=>{
  const list=await getJSON('/json/list');const page=list.find(t=>t.type==='page'&&/outlook\.office/.test(t.url||''));
  const c=await conn(page.webSocketDebuggerUrl);await c.send('Runtime.enable');await c.send('Page.enable');
  // evaluate in all execution contexts
  await new Promise(r=>setTimeout(r,500));
  const ctxs=c.evs.filter(e=>e.method==='Runtime.executionContextCreated').map(e=>e.params.context);
  console.log('CONTEXTS',ctxs.map(x=>x.id+':'+(x.origin||'').slice(0,40)+':'+(x.name||'')).join(' | '));
  for(const ctx of ctxs){
    try{
      const r=await c.send('Runtime.evaluate',{expression:EXPR,returnByValue:true,contextId:ctx.id});
      const v=r.result.value; if(v&&v!=='{"iframes":[],"els":[]}') console.log('--- ctx',ctx.id,ctx.origin,'---'); if(v) console.log(v);
    }catch(e){}
  }
  c.ws.close();process.exit(0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
