const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
function conn(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url);let id=0;const pend=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};ws.onopen=()=>resolve({ws,send:(method,params={},to=20000)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+method))}},to)})});ws.onerror=()=>reject(new Error('ws'));})}
const EXPR=String.raw`(()=>{
  const norm=s=>(s||'').replace(/\s+/g,'');
  const chain=e=>{const a=[];let x=e;for(let i=0;i<5&&x;i++){const r=x.getBoundingClientRect();a.push({tag:x.tagName,cls:(x.className||'').toString().slice(0,38),aria:(x.getAttribute&&x.getAttribute('aria-label'))||'',txt:norm(x.textContent).slice(0,22),x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)});x=x.parentElement;}return a;};
  const cop=[...document.querySelectorAll('[aria-label]')].find(e=>/copilot/i.test(e.getAttribute('aria-label')));
  const nout=[...document.querySelectorAll('span,div,label')].find(e=>e.children.length<=2&&norm(e.textContent)==='新Outlook');
  const buy=[...document.querySelectorAll('button,span,div')].find(e=>/购买Microsoft365/.test(norm(e.textContent))&&e.offsetHeight>0&&e.offsetHeight<60&&e.offsetWidth<220);
  return JSON.stringify({cop:cop?chain(cop):'none',nout:nout?chain(nout):'none',buy:buy?chain(buy):'none'},null,1);
})()`;
(async()=>{
  const list=await getJSON('/json/list');
  const page=list.find(t=>t.type==='page'&&/outlook\.office/.test(t.url||''));
  const c=await conn(page.webSocketDebuggerUrl);await c.send('Runtime.enable');
  const r=await c.send('Runtime.evaluate',{expression:EXPR,returnByValue:true});
  console.log(r.result.value);c.ws.close();process.exit(0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
