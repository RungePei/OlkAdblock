const http=require('http');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:'127.0.0.1',port:9223,path:p},r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>res(JSON.parse(d)))}).on('error',rej)})}
(async()=>{
 const l=await getJSON('/json/list'); const pg=l.find(t=>t.type==='page'&&/outlook/.test(t.url));
 const ws=new WebSocket(pg.webSocketDebuggerUrl);let id=0,pend=new Map();
 const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error('to '+m))}},6000)});
 ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result)}};
 await new Promise(r=>ws.onopen=r);
 await send('Runtime.enable');
 const expr = `(function(){
   var out={hasStyle:!!document.getElementById('olkab-style'), v5:window.__olkAbV5||0, marks:document.querySelectorAll('[data-olkhid]').length, leaves:[]};
   var TEXTS=['广告','廣告']; var els=document.querySelectorAll('div,span,a');
   for(var i=0;i<els.length;i++){var e=els[i];if(e.children.length!==0)continue;var t=(e.textContent||'').replace(/\\s+/g,'');if(TEXTS.indexOf(t)<0)continue;
     var a=e,ogt=null,cls0='',lvl=0;
     for(;lvl<15&&a;lvl++){var cls=(a.className&&a.className.toString())||'';if(lvl===0)cls0=cls;if(cls.indexOf('Ogt7j')>=0&&!ogt)ogt=a;a=a.parentElement;}
     out.leaves.push({leafCls:cls0, ogt:ogt?ogt.className:'NONE', ogtH:ogt?ogt.offsetHeight:-1});
   }
   return JSON.stringify(out);
 })()`;
 let r=await send('Runtime.evaluate',{expression:expr,returnByValue:true});
 console.log(r.result.value);
 ws.close();
})().catch(e=>console.log('ERR',e.message));
