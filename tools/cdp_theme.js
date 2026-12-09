const fs=require('fs'),http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:4000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
const Q=String.raw`(()=>{
  const cs=n=>{try{return getComputedStyle(n).backgroundColor}catch(e){return '?'}};
  const ls={}; for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i); if(/theme|appear|color|dark|light/i.test(k)) ls[k]=localStorage.getItem(k);}
  return JSON.stringify({
    mq_dark: matchMedia('(prefers-color-scheme: dark)').matches,
    bodyBg: cs(document.body), htmlBg: cs(document.documentElement),
    dataTheme: document.documentElement.getAttribute('data-theme'),
    htmlClass: document.documentElement.className,
    appRootTheme: (()=>{const e=document.querySelector('[class*=theme],[data-theme]');return e?e.className+'|'+(e.getAttribute('data-theme')||''):''})(),
    ls
  });
})()`;
(async()=>{
  const list=await getJSON('/json/list');
  const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
  if(!page){console.log('NO_PAGE');process.exit(2)}
  const ws=new WebSocket(page.webSocketDebuggerUrl);let id=0;const pend=new Map();
  const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},6000)});
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws'))});
  await send('Page.enable');await send('Runtime.enable');
  const r=await send('Runtime.evaluate',{expression:Q,returnByValue:true});
  console.log('THEME', r.result.value);
  let s=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync('theme_default.png',Buffer.from(s.data,'base64'));console.log('saved theme_default.png');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
  s=await send('Page.captureScreenshot',{format:'png'}); fs.writeFileSync('theme_light.png',Buffer.from(s.data,'base64'));console.log('saved theme_light.png');
  ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
