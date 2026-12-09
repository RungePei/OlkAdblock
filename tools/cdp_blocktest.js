const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const AD=['*arc.msn.com*','*adnxs.com*','*3lift.com*','*taboola.com*','*archive-digger.com*','*doubleclick.net*','*amazon-adsystem.com*','*adnxs-simple.com*','*smartadserver*','*criteo*'];
const PROBE = `(()=>{
 const lb=document.querySelector('[role=listbox]');
 const rows=[...document.querySelectorAll('[role=option]')];
 if(!lb) return JSON.stringify({s:'no-lb',mailRows:rows.length});
 const lbR=lb.getBoundingClientRect();
 const first=rows[0]?Math.round(rows[0].getBoundingClientRect().y):null;
 let shimVis=0; for(const s of document.querySelectorAll('[class*="ms-Shimmer"]')) if(s.offsetParent) shimVis++;
 let adVis=0; for(const e of document.querySelectorAll('div,span')){ if(e.children.length) continue; const t=(e.textContent||'').replace(/\\s+/g,'').trim(); if((t==='广告'||t==='廣告')&&e.offsetParent) adVis++; }
 let cards=0; for(const e of document.querySelectorAll('[class*="Ogt7j"]')) if(e.getBoundingClientRect().height>40) cards++;
 return JSON.stringify({s:'ok',mailRows:rows.length,firstRowY:first,gap:first!=null?first-Math.round(lbR.y):null,shimVis,adVisible:adVis,bigAds:cards});
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 const hosts={}; let blocked={};
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);
   if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);return;}
   if(m.method==='Network.requestWillBeSent'){try{const u=new URL(m.params.request.url);hosts[u.host]=(hosts[u.host]||0)+1;}catch(e){}}
   if(m.method==='Network.loadingFailed'){const r=m.params.blockedReason||m.params.errorText; blocked[r]=(blocked[r]||0)+1;}
 };
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
 await send('Network.setBlockedURLs',{urls:AD});
 await send('Page.reload',{ignoreCache:true});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 let prev='';
 for(let i=0;i<30;i++){await sleep(350);try{const v=(await send('Runtime.evaluate',{expression:PROBE,returnByValue:true})).result.value;if(v!==prev){console.log('t='+(i*0.35).toFixed(2)+'s '+v);prev=v;}}catch(e){}}
 console.log('--- request hosts ---');
 const hs=Object.entries(hosts).sort((a,b)=>b[1]-a[1]);
 for(const [h,n] of hs) console.log(n+'  '+h);
 console.log('--- blocked/loadingFailed ---', JSON.stringify(blocked));
 const shot=await send('Page.captureScreenshot',{format:'png'});
 require('fs').writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\block_test.png', Buffer.from(shot.data,'base64'));
 console.log('SHOT block_test.png');
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
