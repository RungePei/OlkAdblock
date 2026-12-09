const http=require("http"),fs=require("fs"),path=require("path");
function getJSON(p){return new Promise((res,rej)=>{http.get({host:"127.0.0.1",port:9223,path:p},r=>{let d="";r.on("data",c=>d+=c);r.on("end",()=>res(JSON.parse(d)))}).on("error",rej)})}
const HIDE=fs.readFileSync(path.join(process.env.TEMP,"oksrc","hide_script.js"),"utf8");
(async()=>{const l=await getJSON("/json/list");const pg=l.find(t=>t.type==="page"&&/outlook/.test(t.url));const ws=new WebSocket(pg.webSocketDebuggerUrl);let id=0,pend=new Map();
const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error("to"))}},8000)});
ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);p.res(m.result)}};
await new Promise(r=>ws.onopen=r);await send("Runtime.enable");
await send("Runtime.evaluate",{expression:"window.__olkAbV5=0;"});
let r=await send("Runtime.evaluate",{expression:HIDE,returnByValue:true});
console.log("reinit", JSON.stringify(r.result&&r.result.value));
ws.close();})().catch(e=>console.log("ERR",e.message));
