const http=require('http'),fs=require('fs'),path=require('path');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(JSON.parse(d)))}).on('error',rej)})}
const HIDE = fs.readFileSync(path.join(process.env.TEMP,'oksrc','hide_script.js'),'utf8');
(async()=>{
 const l=await getJSON('/json/list'); const pg=l.find(t=>t.type==='page'&&/outlook/.test(t.url));
 const ws=new WebSocket(pg.webSocketDebuggerUrl);let id=0,pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result)}};
 await new Promise(r=>ws.onopen=r);
 await send('Page.enable'); await send('Runtime.enable');
 // 1) force ad visible: undo our hiding
 await send('Runtime.evaluate',{expression:`(function(){document.querySelectorAll('[data-olkhid]').forEach(function(e){e.removeAttribute('data-olkhid');e.style.display='';});var st=document.getElementById('olkab-style');if(st)st.remove();window.__olkAbV5=0;return 1;})()`,returnByValue:true});
 await new Promise(r=>setTimeout(r,250));
 let s1=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync(process.argv[2],Buffer.from(s1.data,'base64'));
 let vis1=await send('Runtime.evaluate',{expression:`(function(){var T=['广告','廣告'],n=0;for(var e of document.querySelectorAll('div,span')){if(e.children.length)continue;var t=(e.textContent||'').replace(/\\s+/g,'');if(T.indexOf(t)<0)continue;var a=e;for(var j=0;j<15&&a;j++){if(a.offsetHeight>0){if(a.offsetHeight>=8)n++;break}a=a.parentElement}}return n;})()`,returnByValue:true});
 console.log('SHOWN visibleAdRows=', vis1.result.value, '->', process.argv[2]);
 // 2) apply hide again
 await send('Runtime.evaluate',{expression:HIDE,returnByValue:true});
 await new Promise(r=>setTimeout(r,900));
 let s2=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync(process.argv[3],Buffer.from(s2.data,'base64'));
 let vis2=await send('Runtime.evaluate',{expression:`(function(){var T=['广告','廣告'],n=0;for(var e of document.querySelectorAll('div,span')){if(e.children.length)continue;var t=(e.textContent||'').replace(/\\s+/g,'');if(T.indexOf(t)<0)continue;var a=e;for(var j=0;j<15&&a;j++){if(a.offsetHeight>0){if(a.offsetHeight>=8)n++;break}a=a.parentElement}}return n;})()`,returnByValue:true});
 console.log('HIDDEN visibleAdRows=', vis2.result.value, '->', process.argv[3]);
 ws.close();
})().catch(e=>console.log('ERR',e.message));
