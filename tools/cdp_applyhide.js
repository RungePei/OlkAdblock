const fs=require('fs'),http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
function conn(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url);let id=0;const pend=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};ws.onopen=()=>resolve({ws,send:(method,params={},to=20000)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+method))}},to)})});ws.onerror=()=>reject(new Error('ws'));})}
const SCRIPT=fs.readFileSync('C:/Users/Loong/AppData/Local/Temp/hide_new.js','utf8');
const COUNT=String.raw`(()=>{const n=(s)=>{try{return document.querySelectorAll(s).length}catch(e){return -1}};
 const hidden=s=>{let c=0;document.querySelectorAll(s).forEach(e=>{if(e.getAttribute('data-olkhid')==='1')c++});return c};
 return JSON.stringify({copilotBtns:n('[aria-label]'),hiddenCopilot:hidden('[aria-label*="Copilot" i], [aria-label*="copilot" i]'),hiddenAll:hidden('[data-olkhid="1"]')})})()`;
(async()=>{
  const ver=await getJSON('/json/version');const list=await getJSON('/json/list');
  const page=list.find(t=>t.type==='page'&&/outlook\.office/.test(t.url||''));
  try{const b=await conn(ver.webSocketDebuggerUrl);const w=await b.send('Browser.getWindowForTarget',{targetId:page.id});await b.send('Browser.setWindowBounds',{windowId:w.windowId,bounds:{windowState:'normal'}});b.ws.close();}catch(e){console.log('win',e.message)}
  const c=await conn(page.webSocketDebuggerUrl);await c.send('Page.enable');await c.send('Runtime.enable');
  await c.send('Runtime.evaluate',{expression:'try{window.__olkAbV8=0}catch(e){}'});
  const r=await c.send('Runtime.evaluate',{expression:SCRIPT,returnByValue:true});
  console.log('apply result', JSON.stringify(r.result&&r.result.value));
  await new Promise(r=>setTimeout(r,700));
  const cnt=await c.send('Runtime.evaluate',{expression:COUNT,returnByValue:true});
  console.log('counts', cnt.result.value);
  for(let i=0;i<3;i++){try{const s=await c.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync('C:/Users/Loong/AppData/Local/Temp/olk_chrome.png',Buffer.from(s.data,'base64'));console.log('saved olk_chrome.png');break}catch(e){console.log('retry',e.message);await new Promise(r=>setTimeout(r,800))}}
  c.ws.close();process.exit(0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
