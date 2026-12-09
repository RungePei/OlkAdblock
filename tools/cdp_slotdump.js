const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p,timeout:5000},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{try{res(JSON.parse(d))}catch(e){res(d)}})}).on('error',rej)})}
const PROBE = `(()=>{
 const lb=document.querySelector('[role=listbox]');
 if(!lb) return JSON.stringify({s:'no-lb'});
 const lbR=lb.getBoundingClientRect();
 const cands=[];
 // 在列表区域内，找高度 55~120、宽度>250、顶部位于列表前 130px 的行容器
 for(const e of lb.querySelectorAll('div')){
   const r=e.getBoundingClientRect();
   if(r.height<55||r.height>120) continue;
   if(r.width<250) continue;
   if(r.y>lbR.y+130) continue;
   if(r.y<lbR.y-5) continue;
   const attrs={}; for(const a of e.attributes){attrs[a.name]=String(a.value).slice(0,40);}
   cands.push({cls:String(e.className||'').slice(0,60),y:Math.round(r.y),h:Math.round(r.height),role:e.getAttribute('role')||'',attrs,html:e.outerHTML.slice(0,260)});
   if(cands.length>=4)break;
 }
 return JSON.stringify({s:'ok',lbY:Math.round(lbR.y),cands});
})()`;
(async()=>{
 const list=await getJSON('/json/list');
 const page=list.find(t=>t.type==='page'&&/outlook\.office\.com/.test(t.url||''));
 const ws=new WebSocket(page.webSocketDebuggerUrl); let id=0; const pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('timeout '+m))}},8000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
 await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws err'))});
 await send('Page.enable'); await send('Runtime.enable');
 await send('Page.reload',{ignoreCache:true});
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 let prev='';
 for(let i=0;i<26;i++){
   await sleep(300);
   try{const v=(await send('Runtime.evaluate',{expression:PROBE,returnByValue:true})).result.value;
     if(v!==prev){console.log((i*0.3).toFixed(2)+'s '+v);prev=v;}
   }catch(e){}
 }
 ws.close();process.exit(0);
})().catch(e=>{console.log('ERR',e.message);process.exit(1)});
