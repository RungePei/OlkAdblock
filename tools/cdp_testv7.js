const fs=require('fs'), http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const SRC=fs.readFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\hide_v7.js','utf8');
const PROBE = `(()=>{
 const lb=document.querySelector('[role=listbox]');
 if(!lb) return JSON.stringify({s:'no-lb'});
 const lbR=lb.getBoundingClientRect();
 const rows=[...document.querySelectorAll('[role=option]')].slice(0,2).map(e=>Math.round(e.getBoundingClientRect().y));
 let shimVis=0;
 for(const s of document.querySelectorAll('[class*="ms-Shimmer-container"]')){ if(s.offsetParent) shimVis++; }
 const marked=document.querySelectorAll('[data-olkhid]').length;
 const gap = rows.length? rows[0]-Math.round(lbR.y): null;
 return JSON.stringify({lbY:Math.round(lbR.y),rows,gap,shimVis,marked,v7:window.__olkAbV7||0});
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable');
 await send('Page.addScriptToEvaluateOnNewDocument',{source:SRC});
 await send('Page.reload',{ignoreCache:true});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 let prev='';
 for(let i=0;i<30;i++){
   await sleep(300);
   try{const v=(await send('Runtime.evaluate',{expression:PROBE,returnByValue:true})).result.value;
     if(v!==prev){console.log((i*0.3).toFixed(2)+'s '+v);prev=v;}
   }catch(e){}
 }
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
