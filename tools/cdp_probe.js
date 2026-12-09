const http=require('http');
function getJSON(path){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path,timeout:4000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
const EXPR = String.raw`(()=>{
  const texts=['广告','廣告'];
  const out=[];
  for(const e of document.querySelectorAll('*')){
    if(e.children.length!==0) continue;
    const t=(e.textContent||'').replace(/\s+/g,'');
    if(!texts.includes(t)) continue;
    let a=e; const chain=[];
    for(let i=0;i<16&&a;i++){
      const cs=getComputedStyle(a);
      chain.push({lvl:i,tag:a.tagName,cls:(a.className||'').toString().slice(0,60),h:a.offsetHeight,w:a.offsetWidth,role:a.getAttribute&&a.getAttribute('role'),disp:cs.display,vis:cs.visibility});
      a=a.parentElement;
    }
    out.push({text:t, marked:(e.closest('[data-olkhid]')?e.closest('[data-olkhid]').className:'NONE'), rootHas:!!document.querySelector('[data-olkhid]'), chain});
  }
  return JSON.stringify(out);
})()`;
(async()=>{
  const list=await getJSON('/json/list');
  const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
  const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
  const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to'))}},6000)});
  ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result)}};
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws'))});
  await send('Runtime.enable');
  const r=await send('Runtime.evaluate',{expression:EXPR,returnByValue:true});
  console.log(r.result.value);
  ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
