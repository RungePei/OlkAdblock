const fs=require('fs'), http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const CLICK_FOCUS = `(()=>{const tabs=[...document.querySelectorAll('[role=tab]')];const t=tabs.find(x=>/重点/.test((x.textContent||''))&&!/其他/.test((x.textContent||'')));if(t){t.click();return 'clicked 重点';}return 'no-focus;'+tabs.map(x=>x.textContent.trim()).join(',');})()`;
const CHECK = `(()=>{
 const s2=document.getElementById('olkab-style2');
 const b=document.getElementById('owaBuyMicrosoft365Btn_container');
 const marked=[...document.querySelectorAll('[data-olkhid]')].map(e=>({id:e.id||'',cls:String(e.className||'').slice(0,24),disp:getComputedStyle(e).display,h:e.offsetHeight}));
 return JSON.stringify({v6:window.__olkAbV6||0,style2:!!s2,buyDisplay:b?getComputedStyle(b).display:'absent',buyVisible:b?!!b.offsetParent:false,marked});
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable');
 console.log('CLICK',(await send('Runtime.evaluate',{expression:CLICK_FOCUS,returnByValue:true})).result.value);
 await new Promise(r=>setTimeout(r,2200));
 console.log('CHECK',(await send('Runtime.evaluate',{expression:CHECK,returnByValue:true})).result.value);
 const shot=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\final.png', Buffer.from(shot.data,'base64'));
 console.log('SHOT final.png');
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
