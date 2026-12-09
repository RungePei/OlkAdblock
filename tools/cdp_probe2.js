const fs=require('fs'), http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const EXPR = `(()=>{
 const out={};
 // 1) 购买按钮及其祖先几何
 const btn=[...document.querySelectorAll('button')].find(b=>/购买 Microsoft 365/.test(b.textContent||''));
 if(btn){const path=[];let a=btn;for(let i=0;i<9&&a;i++){const r=a.getBoundingClientRect();path.push({tag:a.tagName,cls:String(a.className||'').slice(0,60),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),disp:getComputedStyle(a).display,id:a.id||''});a=a.parentElement;}
  out.buyPath=path; out.buyOuter=btn.closest('div')?btn.parentElement.parentElement.outerHTML.slice(0,600):btn.outerHTML.slice(0,400);}
 // 2) 名字像广告/推广的容器
 out.likeAd=[];
 for(const e of document.querySelectorAll('[class],[id],[role]')){
   const cls=String(e.className||'')+' '+(e.id||'')+' '+(e.getAttribute&&e.getAttribute('role')||'');
   if(!/\\bad(s|vert|slot)?\\b|promo|upsell|native.?ad|banner|marketing/i.test(cls)) continue;
   const r=e.getBoundingClientRect(); if(r.width<40||r.height<20) continue;
   out.likeAd.push({tag:e.tagName,cls:String(e.className||'').slice(0,60),id:e.id||'',role:e.getAttribute&&e.getAttribute('role')||'',x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),vis:!!e.offsetParent,txt:(e.textContent||'').trim().slice(0,40)});
   if(out.likeAd.length>=25)break;
 }
 // 3) 顶部工具条右半区所有可点元素文本
 out.topRight=[];
 for(const e of document.querySelectorAll('button,[role=button]')){
   const r=e.getBoundingClientRect(); if(r.y>70||r.x<1000||r.width<10) continue;
   out.topRight.push({txt:(e.textContent||'').trim().slice(0,30),cls:String(e.className||'').slice(0,40),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)});
 }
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
 const r=await send('Runtime.evaluate',{expression:EXPR,returnByValue:true});
 console.log(r.result.value);
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
