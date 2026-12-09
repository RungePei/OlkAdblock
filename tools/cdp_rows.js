const fs=require('fs'), http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const CLICK_OTHER = `(()=>{
 const tabs=[...document.querySelectorAll('[role=tab]')];
 const t=tabs.find(x=>/其他/.test(x.textContent||''));
 if(t){t.click();return 'clicked:'+t.textContent.trim();}
 return 'no-other-tab; tabs='+tabs.map(x=>x.textContent.trim()).join(',');
})()`;
const ROWS = `(()=>{
 const rows=[];
 for(const e of document.querySelectorAll('[role=option]')){
   const r=e.getBoundingClientRect();
   rows.push({txt:(e.textContent||'').replace(/\\s+/g,' ').trim().slice(0,80),y:Math.round(r.y),h:Math.round(r.height),disp:getComputedStyle(e).display,vis:!!e.offsetParent});
 }
 // 任意含广告关键词的可见元素
 const kw=[];
 const re=/广告|廣告|Sponsored|Promoted|升级帐|升级账|获取 Outlook 最新|订阅|Premium|购买 Microsoft/i;
 for(const e of document.querySelectorAll('*')){
   if(e.children.length) continue;
   const t=(e.textContent||'').trim();
   if(!t||t.length>80||!re.test(t)) continue;
   const r=e.getBoundingClientRect();
   kw.push({t:t.slice(0,60),cls:String(e.className||'').slice(0,30),x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height),disp:getComputedStyle(e).display,vis:!!e.offsetParent});
 }
 return JSON.stringify({rows:rows.slice(0,30),kw:kw.slice(0,30)});
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable');
 console.log('CLICK', (await send('Runtime.evaluate',{expression:CLICK_OTHER,returnByValue:true})).result.value);
 await new Promise(r=>setTimeout(r,2500));
 console.log('ROWS', (await send('Runtime.evaluate',{expression:ROWS,returnByValue:true})).result.value);
 const shot=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\other_tab.png', Buffer.from(shot.data,'base64'));
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
