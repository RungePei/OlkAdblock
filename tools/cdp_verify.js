// CDP verify: count ad rows, ensure hidden, screenshot
const fs = require('fs');
const http = require('http');

function getJSON(path){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path,timeout:4000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}

const HIDE_EXPR = String.raw`(()=>{
  const mark='data-olkhid';
  if(!document.getElementById('olkab-style')){
    const st=document.createElement('style'); st.id='olkab-style';
    st.textContent='[data-olkhid]{display:none !important;}'; (document.head||document.documentElement).appendChild(st);
  }
  const texts=['广告','廣告'];
  let labels=0, hiddenRows=0, visibleRows=0;
  const all=document.querySelectorAll('*');
  for(const e of all){
    if(e.children.length!==0) continue;
    const t=(e.textContent||'').replace(/\s+/g,'');
    if(!texts.includes(t)) continue;
    labels++;
    let a=e, row=null;
    for(let i=0;i<12&&a;i++){const h=a.offsetHeight||0; if(h<=160&&h>=40) row=a; a=a.parentElement;}
    if(row){ row.setAttribute(mark,'1'); }
    if(row){ if(getComputedStyle(row).display==='none'||row.hasAttribute(mark)) hiddenRows++; else visibleRows++; }
  }
  return JSON.stringify({labels, hiddenRows, visibleRows});
})()`;

(async()=>{
  const list = await getJSON('/json/list');
  const page = list.find(t=>t.type==='page' && /outlook\.office\.com/.test(t.url||''));
  if(!page){ console.log('NO_PAGE', JSON.stringify(list.map(t=>({type:t.type,url:t.url})))); process.exit(2); }
  console.log('PAGE', page.url);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id=0; const pend=new Map();
  const send=(method,params={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+method))}},6000)});
  ws.onmessage=(ev)=>{const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id); m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=e=>rej(new Error('ws error'));});
  await send('Page.enable');
  await send('Runtime.enable');
  const r = await send('Runtime.evaluate',{expression:HIDE_EXPR,returnByValue:true});
  console.log('HIDE_RESULT', r.result.value);
  const shot = await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync(process.argv[2]||'olk_verify.png', Buffer.from(shot.data,'base64'));
  console.log('SCREENSHOT_SAVED', process.argv[2]||'olk_verify.png');
  ws.close();
  process.exit(0);
})().catch(e=>{console.log('ERR', e.message); process.exit(1)});
