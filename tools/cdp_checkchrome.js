const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
function conn(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url);let id=0;const pend=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};ws.onopen=()=>resolve({ws,send:(method,params={},to=20000)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+method))}},to)})});ws.onerror=()=>reject(new Error('ws'));})}
const EXPR=String.raw`(()=>{
 const info=e=>{const s=getComputedStyle(e);const r=e.getBoundingClientRect();return {vis:s.display!=='none'&&s.visibility!=='hidden'&&e.offsetHeight>0,disp:s.display,olk:e.getAttribute('data-olkhid'),x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}};
 const res={};
 // copilot
 res.copilot=[...document.querySelectorAll('[aria-label]')].filter(e=>/copilot/i.test(e.getAttribute('aria-label')||'')).map(e=>({aria:e.getAttribute('aria-label'),...info(e)}));
 // newOutlook exact text leaves
 res.newout=[...document.querySelectorAll('div,span,label')].filter(e=>(e.textContent||'').replace(/\s+/g,'')==='新Outlook').map(e=>({tag:e.tagName,...info(e)}));
 // buy365 visible
 res.buy=[...document.querySelectorAll('button,span,div')].filter(e=>/购买Microsoft365/.test((e.textContent||'').replace(/\s+/g,''))&&e.offsetHeight>0&&e.offsetHeight<60&&e.offsetWidth<220).map(e=>({tag:e.tagName,txt:(e.textContent||'').replace(/\s+/g,'').slice(0,20),...info(e)}));
 return JSON.stringify(res,null,1);
})()`;
(async()=>{
  const list=await getJSON('/json/list');const page=list.find(t=>t.type==='page'&&/outlook\.office/.test(t.url||''));
  const c=await conn(page.webSocketDebuggerUrl);await c.send('Runtime.enable');
  const r=await c.send('Runtime.evaluate',{expression:EXPR,returnByValue:true});
  console.log(r.result.value);c.ws.close();process.exit(0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
