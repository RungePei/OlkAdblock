// 用一个隔离的“模拟收件箱”页面演示隐藏逻辑（不影响真实 Outlook）
const fs = require('fs');
const http = require('http');

function getJSON(path, method){return new Promise((res,rej)=>{
  const opts={host:'127.0.0.1',port:9223,path,method:method||'GET',timeout:5000};
  const r=http.request(opts,resp=>{let d='';resp.on('data',c=>d+=c);resp.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})});
  r.on('error',rej); r.on('timeout',()=>{r.destroy();rej(new Error('timeout'))}); r.end();
})}

const HTML = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="margin:0;padding:24px;font-family:'Segoe UI',Arial,sans-serif;background:#f3f2f1">
<div style="width:460px;background:#fff;border:1px solid #e1dfdd;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.08)">
  <div style="padding:12px 16px;font-weight:600;font-size:15px;border-bottom:1px solid #eee;color:#242424">收件箱</div>
  <div id="list">
    <div class="row" style="display:flex;gap:12px;align-items:center;height:60px;padding:0 16px;border-bottom:1px solid #f0f0f0">
      <div style="width:30px;height:30px;border-radius:50%;background:#0f6cbd;flex:0 0 auto"></div>
      <div style="line-height:1.35"><div style="font-weight:600;color:#1a1a1a">GitHub</div><div style="color:#666;font-size:12px">A third-party OAuth application...</div></div>
    </div>
    <div class="row Ogt7j" id="adrow" style="display:flex;gap:12px;align-items:center;height:60px;padding:0 16px;border-bottom:1px solid #f0f0f0;background:#fff">
      <span class="t4nii" style="color:#8a8a8a;font-size:11px;border:1px solid #c8c8c8;border-radius:4px;padding:1px 5px;flex:0 0 auto">广告</span>
      <div style="line-height:1.35"><div style="font-weight:600;color:#1a1a1a">升级账户</div><div style="color:#666;font-size:12px">获取 Outlook 最新高级功能</div></div>
    </div>
    <div class="row" style="display:flex;gap:12px;align-items:center;height:60px;padding:0 16px;border-bottom:1px solid #f0f0f0">
      <div style="width:30px;height:30px;border-radius:50%;background:#2e7d32;flex:0 0 auto"></div>
      <div style="line-height:1.35"><div style="font-weight:600;color:#1a1a1a">Amazon Web Services</div><div style="color:#666;font-size:12px">所需操作：AWS 账户提示</div></div>
    </div>
  </div>
</div></body></html>`;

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

function connect(url){
  const ws=new WebSocket(url); let id=0; const pend=new Map();
  const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
  ws.onmessage=(ev)=>{const m=JSON.parse(ev.data); if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id); m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  const ready=new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws error'))});
  return {ws,send,ready};
}

(async()=>{
  const ver=await getJSON('/json/version');
  const br=connect(ver.webSocketDebuggerUrl); await br.ready;
  const url='data:text/html;charset=utf-8,'+encodeURIComponent(HTML);
  const t=await br.send('Target.createTarget',{url});
  const tid=t.targetId; console.log('TARGET', tid);
  await new Promise(r=>setTimeout(r,700));
  const list=await getJSON('/json/list');
  const pg=list.find(x=>x.id===tid);
  if(!pg){ console.log('NO_TARGET'); process.exit(2); }
  const c=connect(pg.webSocketDebuggerUrl); await c.ready;
  await c.send('Page.enable'); await c.send('Runtime.enable');
  await new Promise(r=>setTimeout(r,300));
  let shot=await c.send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\synth_before.png', Buffer.from(shot.data,'base64'));
  const hid=await c.send('Runtime.evaluate',{expression:HIDE_EXPR,returnByValue:true});
  console.log('HIDE', hid.result.value);
  await new Promise(r=>setTimeout(r,300));
  shot=await c.send('Page.captureScreenshot',{format:'png'});
  fs.writeFileSync('C:\\Users\\Loong\\AppData\\Local\\Temp\\synth_after.png', Buffer.from(shot.data,'base64'));
  console.log('SAVED');
  await br.send('Target.closeTarget',{targetId:tid});
  c.ws.close(); br.ws.close(); process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
