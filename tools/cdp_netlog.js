const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const reqs=[];
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);
   if(m.method==='Network.requestWillBeSent'){reqs.push(m.params.request.url);return;}
   if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Network.enable'); await send('Page.enable'); await send('Runtime.enable');
 await send('Page.reload',{ignoreCache:true});
 await new Promise(r=>setTimeout(r,14000));
 const uniq=[...new Set(reqs)];
 const hosts={}; for(const u of uniq){try{const h=new URL(u).hostname;hosts[h]=(hosts[h]||0)+1;}catch(e){}}
 const adRe=/adnxs|ads?\.|dsp|doubleclick|googlesyndication|msn\.com|bat\.bing|bing\.com\/ads|amazon-adsystem|taboola|outbrain|adserv|adver|promo/i;
 const adUrls=uniq.filter(u=>adRe.test(u));
 console.log('TOTAL_REQS',uniq.length);
 console.log('HOSTS', JSON.stringify(hosts,null,1));
 console.log('AD_URLS', JSON.stringify(adUrls,null,1));
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
