const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const PROBE = `(()=>{
 const out={t:Date.now()%100000};
 const lb=document.querySelector('[role=listbox]');
 const kids=[];
 if(lb){let c=lb.firstElementChild,n=0;while(c&&n<3){const r=c.getBoundingClientRect();kids.push({cls:String(c.className||'').slice(0,60),y:Math.round(r.y),h:Math.round(r.height),disp:getComputedStyle(c).display,txt:(c.textContent||'').replace(/\\s+/g,' ').trim().slice(0,40),html:c.outerHTML.slice(0,180)});c=c.nextElementSibling;n++;}}
 out.kids=kids;
 // 广告文本出现情况
 const ad=[];
 for(const e of document.querySelectorAll('div,span')){
   if(e.children.length) continue;
   const t=(e.textContent||'').replace(/\\s+/g,'').trim();
   if(t==='广告'||t==='廣告'){const r=e.getBoundingClientRect();ad.push({y:Math.round(r.y),h:Math.round(r.height),vis:!!e.offsetParent});}
 }
 out.adLabels=ad;
 out.marked=document.querySelectorAll('[data-olkhid]').length;
 return JSON.stringify(out);
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable');
 // 本会话也注册一份隐藏脚本，模拟产品在 document-start 注入
 await send('Page.reload',{ignoreCache:false});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 for(let i=0;i<30;i++){
   await sleep(500);
   try{ const v=(await send('Runtime.evaluate',{expression:PROBE,returnByValue:true})).result.value; console.log((i*0.5).toFixed(1)+'s '+v); }
   catch(e){ console.log((i*0.5).toFixed(1)+'s ERR '+e.message); }
 }
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
