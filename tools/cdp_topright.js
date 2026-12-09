const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
function conn(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url);let id=0;const pend=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};ws.onopen=()=>resolve({ws,send:(method,params={},to=20000)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+method))}},to)})});ws.onerror=()=>reject(new Error('ws'));})}
const EXPR=String.raw`(()=>{
 const out=[];
 const all=document.querySelectorAll('body *');
 for(const e of all){
   const s=getComputedStyle(e); if(s.display==='none'||s.visibility==='hidden') continue;
   const r=e.getBoundingClientRect();
   if(r.width<28||r.height<28) continue;
   if(r.top<30||r.top>175) continue;
   if(r.right<1330) continue;
   const isRound = Math.abs(r.width-r.height)<6 && r.width>=30;
   const bg=s.backgroundColor, br=s.borderRadius;
   out.push({tag:e.tagName, id:e.id||'', cls:(e.className&&e.className.toString?e.className.toString():'').slice(0,60), aria:(e.getAttribute('aria-label')||'').slice(0,30), txt:(e.textContent||'').replace(/\s+/g,' ').trim().slice(0,24), x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height), round:isRound, bg:bg, br:br, olk:e.getAttribute('data-olkhid')});
 }
 return JSON.stringify(out,null,1);
})()`;
(async()=>{
  const list=await getJSON('/json/list');const page=list.find(t=>t.type==='page'&&/outlook\.office/.test(t.url||''));
  const c=await conn(page.webSocketDebuggerUrl);await c.send('Runtime.enable');
  const r=await c.send('Runtime.evaluate',{expression:EXPR,returnByValue:true});
  console.log(r.result.value);c.ws.close();process.exit(0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
