const http=require('http'),fs=require('fs');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(JSON.parse(d)))}).on('error',rej)})}
(async()=>{
 const l=await getJSON('/json/list'); const pg=l.find(t=>t.type==='page'&&/outlook/.test(t.url));
 const ws=new WebSocket(pg.webSocketDebuggerUrl);let id=0,pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result)}};
 await new Promise(r=>ws.onopen=r);
 await send('Page.enable'); await send('Runtime.enable');
 // inject a clone of the REAL ad row into the visible listbox
 let r=await send('Runtime.evaluate',{expression:`(function(){
   const lb=document.querySelector('[role=listbox]');
   let ad=null;
   for(const e of document.querySelectorAll('.Ogt7j')){ if(e.offsetHeight===0 && e.innerText && e.innerText.includes('广告')){ ad=e; break; } }
   if(!ad){ for(const e of document.querySelectorAll('.Ogt7j')){ ad=e; break; } }
   if(!lb) return JSON.stringify({err:'no-listbox'});
   if(!ad) return JSON.stringify({err:'no-ad'});
   const c=ad.cloneNode(true); c.id='__demoAd'; c.removeAttribute('data-olkhid');
   c.style.display='block';
   c.querySelectorAll('[style]').forEach(x=>{ x.style.display=''; });
   lb.insertBefore(c, lb.firstElementChild);
   return JSON.stringify({ok:1, adText:(c.innerText||'').replace(/\\s+/g,' ').slice(0,80), h:c.offsetHeight});
 })()`,returnByValue:true});
 console.log('INJECT', r.result.value);
 let s1=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync(process.argv[2],Buffer.from(s1.data,'base64'));
 console.log('SHOT1',process.argv[2]);
 await new Promise(x=>setTimeout(x,1800));
 let chk=await send('Runtime.evaluate',{expression:`(function(){const c=document.getElementById('__demoAd');if(!c)return 'removed';const hid=c.hasAttribute('data-olkhid')||getComputedStyle(c).display==='none';return JSON.stringify({present:1,hiddenByData:c.hasAttribute('data-olkhid'),display:getComputedStyle(c).display,offsetH:c.offsetHeight});})()`,returnByValue:true});
 console.log('AFTER', chk.result.value);
 let s2=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync(process.argv[3],Buffer.from(s2.data,'base64'));
 console.log('SHOT2',process.argv[3]);
 // cleanup
 await send('Runtime.evaluate',{expression:`(function(){const c=document.getElementById('__demoAd');if(c)c.remove();return 'cleanup';})()`,returnByValue:true});
 ws.close();
})().catch(e=>console.log('ERR',e.message));
