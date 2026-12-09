const http=require("http"),fs=require("fs");
function getJSON(p){return new Promise((res,rej)=>{http.get({host:"127.0.0.1",port:9223,path:p},r=>{let d="";r.on("data",c=>d+=c);r.on("end",()=>res(JSON.parse(d)))}).on("error",rej)})}
const PROBE=`(()=>{const T=["广告","廣告"];let out=[];for(const e of document.querySelectorAll("*")){if(e.children.length!==0)continue;const t=(e.textContent||"").replace(/\\s+/g,"");if(!T.includes(t))continue;let a=e,row=null;for(let i=0;i<15&&a;i++){if((a.offsetHeight||0)>0){row=a;break;}a=a.parentElement;}out.push({t,rowH:row?row.offsetHeight:0,rowCls:row?(row.className||"").toString().slice(0,30):""});}return JSON.stringify(out);})()`;
(async()=>{const l=await getJSON("/json/list");const pg=l.find(t=>t.type==="page"&&/outlook/.test(t.url));const ws=new WebSocket(pg.webSocketDebuggerUrl);let id=0,pend=new Map();
const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error("to "+m))}},9000)});
ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);p.res(m.result)}};
await new Promise(r=>ws.onopen=r);await send("Runtime.enable");
// click 其他 tab
let c=await send("Runtime.evaluate",{expression:"(function(){for(const t of document.querySelectorAll('[role=tab]')){if((t.textContent||'').trim()==='其他'){t.click();return 'clicked';}}return 'no-tab';})()",returnByValue:true});
console.log("CLICK",c.result.value);
await new Promise(r=>setTimeout(r,4000));
let a=await send("Runtime.evaluate",{expression:PROBE,returnByValue:true});console.log("OTHER_ADS",a.result.value);
// focus mode off: click 重点 back on
await send("Runtime.evaluate",{expression:"(function(){for(const t of document.querySelectorAll('[role=tab]')){if((t.textContent||'').trim()==='重点'){t.click();return 'focused';}}return 'no';})()",returnByValue:true});
await new Promise(r=>setTimeout(r,2500));
const s=await send("Page.captureScreenshot",{format:"png"});fs.writeFileSync(process.argv[2],Buffer.from(s.data,"base64"));console.log("SHOT",process.argv[2]);ws.close();})().catch(e=>console.log("ERR",e.message));
