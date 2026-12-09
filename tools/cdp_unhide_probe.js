const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(JSON.parse(d)))}).on('error',rej)})}
(async()=>{
 const l=await getJSON('/json/list'); const pg=l.find(t=>t.type==='page'&&/outlook/.test(t.url));
 const ws=new WebSocket(pg.webSocketDebuggerUrl);let id=0,pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to'))}},6000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);p.res(m.result)}};
 await new Promise(r=>ws.onopen=r);
 await send('Runtime.enable');
 const expr=`(function(){
   document.querySelectorAll('[data-olkhid]').forEach(function(e){e.removeAttribute('data-olkhid');e.style.display='';});
   var st=document.getElementById('olkab-style'); if(st) st.remove();
   var T=['广告','廣告'], res=[];
   var els=document.querySelectorAll('div,span,a');
   for(var i=0;i<els.length;i++){var e=els[i];if(e.children.length)continue;var t=(e.textContent||'').replace(/\\s+/g,'');if(T.indexOf(t)<0)continue;
     var a=e,vis=null;for(var j=0;j<15&&a;j++){if(a.offsetHeight>0){vis=a;break;}a=a.parentElement;}
     res.push({t:t,visible:!!vis,h:vis?vis.offsetHeight:0,cls:vis?(vis.className||'').toString().slice(0,30):''});
   }
   return JSON.stringify(res);
 })()`;
 let r=await send('Runtime.evaluate',{expression:expr,returnByValue:true});
 console.log('PROBE_NO_HIDE', r.result.value);
 ws.close();
})().catch(e=>console.log('ERR',e.message));
