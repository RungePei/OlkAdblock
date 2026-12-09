const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(JSON.parse(d)))}).on('error',rej)})}
(async()=>{
 const l=await getJSON('/json/list'); const pg=l.find(t=>t.type==='page'&&/outlook/.test(t.url));
 const ws=new WebSocket(pg.webSocketDebuggerUrl);let id=0,pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res});ws.send(JSON.stringify({id:i,method:m,params:p}))});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){pend.get(m.id).res(m.result);pend.delete(m.id)}};
 await new Promise(r=>ws.onopen=r);
 await send('Runtime.enable');
 let r=await send('Runtime.evaluate',{expression:"(function(){var b=document.querySelector('[data-olkhid]');return b?b.outerHTML.slice(0,120):'NONE';})()",returnByValue:true});
 console.log('markedEl:', r.result.value);
 ws.close();
})();
