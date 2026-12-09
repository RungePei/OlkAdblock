const fs=require('fs'),http=require('http');
function getJSON(port,p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
function conn(url){return new Promise((resolve,reject)=>{const ws=new WebSocket(url);let id=0;const pend=new Map();ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};ws.onopen=()=>resolve({ws,send:(method,params={},to=20000)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method,params}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+method))}},to)})});ws.onerror=()=>reject(new Error('ws err'));})}
(async()=>{
  const ver=await getJSON(9223,'/json/version');
  const list=await getJSON(9223,'/json/list');
  const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
  console.log('page id',page.id,'browser ws',!!ver.webSocketDebuggerUrl);
  const b=await conn(ver.webSocketDebuggerUrl);
  try{
    const w=await b.send('Browser.getWindowForTarget',{targetId:page.id});
    console.log('windowId',w.windowId,'bounds',JSON.stringify(w.bounds));
    await b.send('Browser.setWindowBounds',{windowId:w.windowId,bounds:{windowState:'normal'}});
    await b.send('Browser.setWindowBounds',{windowId:w.windowId,bounds:{windowState:'normal',left:60,top:40,width:1500,height:920}});
    console.log('restored to normal');
  }catch(e){console.log('win ctrl err',e.message)}
  b.ws.close();
  await new Promise(r=>setTimeout(r,2500));
  const c=await conn(page.webSocketDebuggerUrl);
  await c.send('Page.enable');await c.send('Runtime.enable');
  const v=await c.send('Runtime.evaluate',{expression:'JSON.stringify({vis:document.visibilityState,mq:matchMedia("(prefers-color-scheme: dark)").matches,theme:localStorage.getItem("olk-UsersNormalizedTheme")})',returnByValue:true});
  console.log('STATE',v.result.value);
  for(let i=0;i<3;i++){try{const s=await c.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync('C:/Users/Loong/AppData/Local/Temp/olk_visible.png',Buffer.from(s.data,'base64'));console.log('saved olk_visible.png');break}catch(e){console.log('retry',e.message);await new Promise(r=>setTimeout(r,1000))}}
  c.ws.close();process.exit(0);
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
