const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const PROBE = `(()=>{
 const out={};
 // 找所有广告相关容器（Ogt7j 卡片 / 含“广告”标签的最近行）
 const cards=[];
 for(const e of document.querySelectorAll('[class*="Ogt7j"]')){
   const r=e.getBoundingClientRect();
   const imgs=[...e.querySelectorAll('img')].map(i=>i.src||i.getAttribute('data-src')||'').filter(Boolean);
   const ifr=[...e.querySelectorAll('iframe')].map(i=>i.src||'');
   cards.push({y:Math.round(r.y),h:Math.round(r.height),disp:getComputedStyle(e).display,imgs,ifr,html:e.innerHTML.replace(/\\s+/g,' ').slice(0,300)});
   if(cards.length>=5)break;
 }
 out.cards=cards;
 // 全文档里出现的广告域名资源
 const urls=[];
 const re=/adnxs|msft-ssp|arc\\.msn|3lift|doubleclick|amazon-adsystem|taboola|outbrain|adserv/i;
 for(const el of document.querySelectorAll('img,iframe,script,link,source')){
   const u=el.src||el.href||'';
   if(u&&re.test(u)) urls.push(el.tagName+' '+u.slice(0,160));
 }
 out.adUrls=[...new Set(urls)];
 // 当前所有“广告”叶子（含隐藏）及其最近 Ogt7j 祖先尺寸
 const labels=[];
 for(const e of document.querySelectorAll('div,span')){
   if(e.children.length) continue;
   const t=(e.textContent||'').replace(/\\s+/g,'').trim();
   if(t==='广告'||t==='廣告'){const r=e.getBoundingClientRect();labels.push({y:Math.round(r.y),h:Math.round(r.height),vis:!!e.offsetParent,marked:!!e.closest('[data-olkhid]')});}
 }
 out.labels=labels;
 out.iframes=[...document.querySelectorAll('iframe')].map(i=>({src:(i.src||'').slice(0,140),vis:!!i.offsetParent}));
 return JSON.stringify(out);
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Runtime.enable');
 console.log((await send('Runtime.evaluate',{expression:PROBE,returnByValue:true})).result.value);
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
