const fs=require('fs'), http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const APPLY = `(()=>{
 let s=document.getElementById('olkab-buy-test');
 if(!s){s=document.createElement('style');s.id='olkab-buy-test';s.textContent='#owaBuyMicrosoft365Btn_container{display:none!important;}';document.head.appendChild(s);}
 const b=document.getElementById('owaBuyMicrosoft365Btn_container');
 const cs=b?getComputedStyle(b).display:'absent';
 return JSON.stringify({present:!!b,display:cs});
})()`;
const CHECK = `(()=>{
 const b=document.getElementById('owaBuyMicrosoft365Btn_container');
 return JSON.stringify({present:!!b,display:b?getComputedStyle(b).display:'absent',rect:b?JSON.stringify(b.getBoundingClientRect()):''});
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable');
 console.log('APPLY', (await send('Runtime.evaluate',{expression:APPLY,returnByValue:true})).result.value);
 const shot=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\buy_hidden.png', Buffer.from(shot.data,'base64'));
 console.log('CHECK', (await send('Runtime.evaluate',{expression:CHECK,returnByValue:true})).result.value);
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
