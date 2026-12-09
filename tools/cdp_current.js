const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const PROBE = `(()=>{
 const out={url:location.href};
 const KW=/广告|廣告|Sponsored|Promoted|赞助|贊助|推广|推廣|Ad\\b|Premium|升级|升級|购买/;
 const hits=[];
 for(const e of document.querySelectorAll('body *')){
   if(e.children.length>2) continue;
   const t=(e.textContent||'').replace(/\\s+/g,' ').trim();
   if(!t||t.length>60) continue;
   if(!KW.test(t)) continue;
   const r=e.getBoundingClientRect();
   if(r.width<20||r.height<5) continue;
   hits.push({tag:e.tagName,cls:(e.className&&e.className.toString?e.className.toString():'').slice(0,80),y:Math.round(r.y),h:Math.round(r.height),w:Math.round(r.width),vis:!!e.offsetParent,marked:!!e.closest('[data-olkhid]'),txt:t.slice(0,50)});
   if(hits.length>=40)break;
 }
 out.hits=hits;
 out.iframes=[...document.querySelectorAll('iframe')].map(i=>{const r=i.getBoundingClientRect();return {src:(i.src||'').slice(0,160),y:Math.round(r.y),h:Math.round(r.height),w:Math.round(r.width),vis:!!i.offsetParent};}).filter(x=>x.h||x.w);
 const hosts={};
 for(const e of performance.getEntriesByType('resource')){try{const h=new URL(e.name).host;hosts[h]=(hosts[h]||0)+1;}catch(_){}}
 out.hosts=Object.entries(hosts).sort((a,b)=>b[1]-a[1]).slice(0,40);
 out.og=[...document.querySelectorAll('[class*="Ogt7j"]')].map(e=>{const r=e.getBoundingClientRect();return{y:Math.round(r.y),h:Math.round(r.height),disp:getComputedStyle(e).display,vis:!!e.offsetParent};}).filter(x=>x.h>0);
 return JSON.stringify(out);
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const pages=list.filter(t=>t.type==='page');
 let page=pages.find(t=>/outlook\.office\.com\/mail/.test(t.url||''))||pages[0];
 console.log('TARGETS:', pages.map(p=>p.url).join(' | '));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable');
 const r=await send('Runtime.evaluate',{expression:PROBE,returnByValue:true});
 console.log(r.result.value);
 const shot=await send('Page.captureScreenshot',{format:'png'});
 require('fs').writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\cur_now.png', Buffer.from(shot.data,'base64'));
 console.log('SHOT cur_now.png');
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
