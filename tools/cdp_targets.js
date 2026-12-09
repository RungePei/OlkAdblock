const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
const Q=String.raw`(()=>{const ls={};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(/UsersNormalizedTheme$|Appearance|ColorScheme|darkMode/i.test(k))ls[k]=localStorage.getItem(k);}return JSON.stringify({mq_dark:matchMedia('(prefers-color-scheme: dark)').matches,theme:localStorage.getItem('olk-UsersNormalizedTheme'),img:localStorage.getItem('olk-UsersNormalizedThemeImage'),bodyBg:getComputedStyle(document.body).backgroundColor,vis:document.visibilityState,ls})})()`;
(async()=>{
  const list=await getJSON('/json/list');
  console.log('TARGETS', list.length);
  for(const t of list){ console.log(`- [${t.type}] ${t.title||''} :: ${t.url||''}`); }
  for(const t of list.filter(x=>x.type==='page'&&/outlook\.office\.com/.test(x.url||''))){
    try{
      const ws=new WebSocket(t.webSocketDebuggerUrl);let id=0;const pend=new Map();
      const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to'))}},5000)});
      ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
      await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws'))});
      await send('Runtime.enable');
      const r=await send('Runtime.evaluate',{expression:Q,returnByValue:true});
      console.log('THEME', t.url.slice(0,60), '=>', r.result.value);
      ws.close();
    }catch(e){console.log('ERR target',e.message)}
  }
  process.exit(0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
