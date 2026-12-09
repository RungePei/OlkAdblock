const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
function conn(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url);let id=0;const pend=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};ws.onopen=()=>resolve({ws,send:(method,params={},to=20000)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+method))}},to)})});ws.onerror=()=>reject(new Error('ws'));})}
const EXPR=String.raw`(()=>{
 const out=[];
 function walk(root){
   for(const e of root.querySelectorAll('*')){
     const s=getComputedStyle(e); if(s.display==='none'||s.visibility==='hidden'||s.opacity==='0') continue;
     const r=e.getBoundingClientRect();
     if(r.width<18||r.height<18||r.width>90||r.height>90) { if(e.shadowRoot)walk(e.shadowRoot); continue; }
     const br=parseFloat(s.borderRadius)||0;
     const isRound = br>=Math.min(r.width,r.height)/2-2 || (Math.abs(r.width-r.height)<6 && br>=r.width/2-3);
     if(r.top>=55 && r.top<=175 && r.right>1400 && isRound){
       out.push({tag:e.tagName, id:e.id||'', cls:(e.className&&e.className.toString?e.className.toString():'').slice(0,70), aria:(e.getAttribute('aria-label')||'').slice(0,40), title:e.getAttribute('title')||'', txt:(e.textContent||'').replace(/\s+/g,' ').trim().slice(0,20), x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height), bg:s.backgroundColor, br:s.borderRadius, olk:e.getAttribute('data-olkhid'), html:e.outerHTML.slice(0,160)});
     }
     if(e.shadowRoot)walk(e.shadowRoot);
   }
 }
 walk(document);
 return JSON.stringify({n:out.length, out},null,1);
})()`;
(async()=>{
  const list=await getJSON('/json/list');console.log('TARGETS:');for(const t of list)console.log(' ',t.type,t.url.slice(0,90));
  const page=list.find(t=>t.type==='page'&&/outlook\.office/.test(t.url||''));
  const c=await conn(page.webSocketDebuggerUrl);await c.send('Runtime.enable');
  const r=await c.send('Runtime.evaluate',{expression:EXPR,returnByValue:true});
  console.log(r.result.value);c.ws.close();process.exit(0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
