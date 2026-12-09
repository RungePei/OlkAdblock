const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const PROBE = `(()=>{
 const lb=document.querySelector('[role=listbox]');
 if(!lb) return JSON.stringify({stage:'no-listbox'});
 const r=lb.getBoundingClientRect();
 const px=Math.round(r.x+120), py=Math.round(r.y+35);
 const el=document.elementFromPoint(px,py);
 const chain=[];
 let a=el; for(let i=0;i<7&&a;i++){const rr=a.getBoundingClientRect();chain.push(a.tagName+'|'+String(a.className||'').slice(0,45)+'|y'+Math.round(rr.y)+' h'+Math.round(rr.height));a=a.parentElement;}
 const rows=[...document.querySelectorAll('[role=option]')].slice(0,2).map(e=>({y:Math.round(e.getBoundingClientRect().y)}));
 return JSON.stringify({px,py,rows,chain,txt:(el?el.textContent||'':'').replace(/\\s+/g,' ').trim().slice(0,30)});
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable');
 await send('Page.reload',{ignoreCache:true});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 let prev='';
 for(let i=0;i<30;i++){
   await sleep(350);
   try{const v=(await send('Runtime.evaluate',{expression:PROBE,returnByValue:true})).result.value;
     if(v!==prev){console.log((i*0.35).toFixed(2)+'s '+v);prev=v;}
   }catch(e){}
 }
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
