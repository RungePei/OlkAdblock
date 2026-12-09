const fs=require('fs'), http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const SCAN = `(()=>{
 const res=[];
 const re=/广告|廣告|升级|升级账户|升级帐户|Premium|获取 Outlook 最新|订阅|Upgrade|Microsoft 365/i;
 for(const e of document.querySelectorAll('*')){
   if(e.children.length!==0) continue;
   const t=(e.textContent||'').trim();
   if(!t || t.length>60) continue;
   if(!re.test(t)) continue;
   let a=e,path=[]; for(let i=0;i<7&&a;i++){path.push(a.tagName+'|'+String(a.className||'').slice(0,40)+'|h'+a.offsetHeight);a=a.parentElement;}
   res.push({t:t.slice(0,50), cls:String(e.className||'').slice(0,40), h:e.offsetHeight, disp:getComputedStyle(e).display, vis:!!e.offsetParent, marked:!!e.closest('[data-olkhid]'), path:path.join(' < ')});
 }
 return JSON.stringify(res.slice(0,40));
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 console.log('TARGETS', JSON.stringify(list.map(t=>({type:t.type,url:(t.url||'').slice(0,90)}))));
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 if(!page){console.log('NO_PAGE');process.exit(2);}
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable');
 const r=await send('Runtime.evaluate',{expression:SCAN,returnByValue:true});
 console.log('SCAN', r.result.value);
 const shot=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\cur.png', Buffer.from(shot.data,'base64'));
 console.log('SHOT saved');
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
