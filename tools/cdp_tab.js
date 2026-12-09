const http=require('http'),fs=require('fs');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(JSON.parse(d)))}).on('error',rej)})}
const ADCOUNT = String.raw`(()=>{
  const T=['广告','廣告']; let out=[];
  for(const e of document.querySelectorAll('*')){
    if(e.children.length!==0) continue;
    const t=(e.textContent||'').replace(/\s+/g,'');
    if(!T.includes(t)) continue;
    // find nearest ancestor with height>0
    let a=e, visRow=null;
    for(let i=0;i<12&&a;i++){ if((a.offsetHeight||0)>0){visRow=a;break;} a=a.parentElement; }
    out.push({text:t, visible:!!visRow, rowH: visRow?visRow.offsetHeight:0, rowCls: visRow?(visRow.className||'').toString().slice(0,40):''});
  }
  return JSON.stringify(out);
})()`;
(async()=>{
 const l=await getJSON('/json/list'); const pg=l.find(t=>t.type==='page'&&/outlook/.test(t.url));
 const ws=new WebSocket(pg.webSocketDebuggerUrl);let id=0,pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+m))}},6000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result)}};
 await new Promise(r=>ws.onopen=r);
 await send('Page.enable'); await send('Runtime.enable');
 // list tabs
 let tabs=await send('Runtime.evaluate',{expression:"JSON.stringify([...document.querySelectorAll('[role=tab]')].map(t=>({t:(t.textContent||'').trim(),sel:t.getAttribute('aria-selected')})))",returnByValue:true});
 console.log('TABS', tabs.result.value);
 // click '其他' tab
 let c=await send('Runtime.evaluate',{expression:"(function(){for(const t of document.querySelectorAll('[role=tab]')){if((t.textContent||'').trim()==='其他'){t.click();return 'clicked';}}return 'no-tab';})()",returnByValue:true});
 console.log('CLICK', c.result.value);
 await new Promise(r=>setTimeout(r,2500));
 let a=await send('Runtime.evaluate',{expression:ADCOUNT,returnByValue:true});
 console.log('ADS', a.result.value);
 const shot=await send('Page.captureScreenshot',{format:'png'});
 fs.writeFileSync(process.argv[2]||'olk_tab.png',Buffer.from(shot.data,'base64'));
 console.log('SHOT',process.argv[2]||'olk_tab.png');
 ws.close();
})().catch(e=>{console.log('ERR',e.message)});
