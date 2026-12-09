// 在真实邮件列表里插入一条“模拟广告行”，截图 before/after 验证被隐藏
const fs = require('fs');
const http = require('http');
function getJSON(path){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path,timeout:4000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){rej(e)}})}).on('error',rej)})}

const ADD_EXPR = `(()=>{
  const old=document.getElementById('dsh-mockad'); if(old) old.remove();
  const first=document.querySelector('[role="option"]');
  if(!first) return JSON.stringify({ok:false,reason:'no first row'});
  const row=document.createElement('div');
  row.id='dsh-mockad'; row.className='Ogt7j';
  row.style.cssText='display:flex;align-items:center;gap:10px;height:58px;min-height:58px;padding:0 12px;background:#ffffff;border-bottom:1px solid #e6e6e6;font-family:Segoe UI,Arial,sans-serif';
  const tag=document.createElement('span'); tag.className='t4nii'; tag.textContent='广告';
  tag.style.cssText='color:#8a8a8a;font-size:11px;border:1px solid #c8c8c8;border-radius:4px;padding:1px 5px;flex:0 0 auto';
  const dot=document.createElement('div'); dot.style.cssText='width:28px;height:28px;border-radius:50%;background:#0f6cbd;flex:0 0 auto';
  const t1=document.createElement('div'); t1.textContent='升级账户'; t1.style.cssText='font-weight:600;color:#1a1a1a;font-size:14px';
  const t2=document.createElement('div'); t2.textContent='获取 Outlook 最新高级功能'; t2.style.cssText='color:#666;font-size:12px';
  const col=document.createElement('div'); col.style.cssText='display:flex;flex-direction:column;line-height:1.3';
  col.appendChild(t1); col.appendChild(t2);
  row.appendChild(tag); row.appendChild(dot); row.appendChild(col);
  first.parentElement.insertBefore(row, first);
  return JSON.stringify({ok:true,h:row.offsetHeight,parent:first.parentElement.getAttribute('role')||first.parentElement.className});
})()`;

const HIDE_EXPR = `(()=>{
  if(!document.getElementById('olkab-style')){
    const st=document.createElement('style'); st.id='olkab-style';
    st.textContent='[data-olkhid]{display:none !important;}'; (document.head||document.documentElement).appendChild(st);
  }
  const texts=['广告','廣告']; let labels=0,marks=0;
  for(const e of document.querySelectorAll('*')){
    if(e.children.length!==0) continue;
    const t=(e.textContent||'').replace(/\\s+/g,'');
    if(!texts.includes(t)) continue; labels++;
    let a=e,row=null;
    for(let i=0;i<12&&a;i++){const h=a.offsetHeight||0; if(h<=160&&h>=40) row=a; a=a.parentElement;}
    if(row){row.setAttribute('data-olkhid','1'); marks++;}
  }
  return JSON.stringify({labels,marks});
})()`;

const CHECK_EXPR = `(()=>{const r=document.getElementById('dsh-mockad'); if(!r) return JSON.stringify({exists:false}); return JSON.stringify({exists:true,display:getComputedStyle(r).display,marked:r.hasAttribute('data-olkhid'),h:r.offsetHeight});})()`;

(async()=>{
  const list = await getJSON('/json/list');
  const page = list.find(t=>t.type==='page' && /outlook\.office\.com/.test(t.url||''));
  if(!page){ console.log('NO_PAGE'); process.exit(2); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id=0; const pend=new Map();
  const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
  ws.onmessage=(ev)=>{const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id); m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws error'));});
  await send('Page.enable'); await send('Runtime.enable');
  const add=await send('Runtime.evaluate',{expression:ADD_EXPR,returnByValue:true});
  console.log('ADD', add.result.value);
  await new Promise(r=>setTimeout(r,250));
  let shot=await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\mockad_before.png', Buffer.from(shot.data,'base64'));
  const hid=await send('Runtime.evaluate',{expression:HIDE_EXPR,returnByValue:true});
  console.log('HIDE', hid.result.value);
  await new Promise(r=>setTimeout(r,250));
  const chk=await send('Runtime.evaluate',{expression:CHECK_EXPR,returnByValue:true});
  console.log('CHECK', chk.result.value);
  shot=await send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\mockad_after.png', Buffer.from(shot.data,'base64'));
  console.log('SAVED');
  await send('Runtime.evaluate',{expression:"(()=>{const r=document.getElementById('dsh-mockad'); if(r) r.remove(); return 'cleaned';})()",returnByValue:true});
  ws.close(); process.exit(0);
})().catch(e=>{console.log('ERR', e.message); process.exit(1)});
