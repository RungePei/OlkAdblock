const fs=require('fs'),http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:4000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}
(async()=>{
  const list=await getJSON('/json/list');
  const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
  if(!page){console.log('NO_PAGE');process.exit(2)}
  const ws=new WebSocket(page.webSocketDebuggerUrl);let id=0;const pend=new Map();
  const send=(m,p={},to=15000)=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},to)});
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws'))});
  await send('Page.enable');await send('Runtime.enable');
  const shot=async(tag)=>{for(let i=0;i<3;i++){try{const s=await send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(tag,Buffer.from(s.data,'base64'));console.log('saved',tag);return}catch(e){console.log('retry',tag,e.message);await new Promise(r=>setTimeout(r,800))}}console.log('FAIL',tag)};
  await send('Emulation.setEmulatedMedia',{});
  await shot('theme_default.png');
  await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
  await shot('theme_light.png');
  ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
