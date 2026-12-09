const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const PROBE = `(()=>{
 const lb=document.querySelector('[role=listbox]');
 const rows=[...document.querySelectorAll('[role=option]')];
 if(!lb) return JSON.stringify({s:'no-lb',mailRows:rows.length});
 const lbR=lb.getBoundingClientRect();
 const first=rows[0]?Math.round(rows[0].getBoundingClientRect().y):null;
 let shimVis=0; for(const s of document.querySelectorAll('[class*="ms-Shimmer"]')) if(s.offsetParent) shimVis++;
 let adVis=0; for(const e of document.querySelectorAll('div,span')){ if(e.children.length) continue; const t=(e.textContent||'').replace(/\\s+/g,'').trim(); if((t==='广告'||t==='廣告')&&e.offsetParent) adVis++; }
 let cards=0; for(const e of document.querySelectorAll('[class*="Ogt7j"]')) if(e.getBoundingClientRect().height>40) cards++;
 const perf=performance.getEntriesByType('resource').map(r=>r.name).filter(u=>/adnxs|arc\\.msn|3lift|taboola|archive-digger|doubleclick|amazon-adsystem|criteo/i.test(u));
 return JSON.stringify({s:'ok',mailRows:rows.length,gap:first!=null?first-Math.round(lbR.y):null,shimVis,adVisible:adVis,bigAds:cards,perfAdRes:perf.length});
})()`;
const ADRE=/adnxs|arc\.msn|3lift|taboola|archive-digger|doubleclick|amazon-adsystem|criteo/i;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 const adReq={}, blocked={};
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);
   if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);return;}
   if(m.method==='Network.requestWillBeSent'){const u=m.params.request.url; if(ADRE.test(u)){try{adReq[new URL(u).host]=(adReq[new URL(u).host]||0)+1;}catch(e){adReq[u]=(adReq[u]||0)+1;}}}
   if(m.method==='Network.loadingFailed'){const r=m.params.blockedReason||('ERR:'+m.params.errorText); blocked[r]=(blocked[r]||0)+1;}
 };
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
 await send('Page.reload',{ignoreCache:true});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 let prev='';
 for(let i=0;i<34;i++){await sleep(350);try{const v=(await send('Runtime.evaluate',{expression:PROBE,returnByValue:true})).result.value;if(v!==prev){console.log('t='+(i*0.35).toFixed(2)+'s '+v);prev=v;}}catch(e){}}
 console.log('ad requests seen (by host):', JSON.stringify(adReq));
 console.log('loadingFailed/blocked:', JSON.stringify(blocked));
 const shot=await send('Page.captureScreenshot',{format:'png'});
 require('fs').writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\netblock_verify.png', Buffer.from(shot.data,'base64'));
 console.log('SHOT netblock_verify.png');
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
