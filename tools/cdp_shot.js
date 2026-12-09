const http=require('http'),fs=require('fs');
function getJSON(p){return new Promise((res,rej)=>{http.get({host:"127.0.0.1",port:9223,path:p},r=>{let d="";r.on("data",c=>d+=c);r.on("end",()=>res(JSON.parse(d)))}).on("error",rej)})}
(async()=>{const l=await getJSON("/json/list");const pg=l.find(t=>t.type==="page"&&/outlook/.test(t.url));const ws=new WebSocket(pg.webSocketDebuggerUrl);let id=0,pend=new Map();
const send=(m,p={})=>new Promise((res,rej)=>{const i=++id;pend.set(i,{res,rej});ws.send(JSON.stringify({id:i,method:m,params:p}));setTimeout(()=>{if(pend.has(i)){pend.delete(i);rej(new Error("to"))}},8000)});
ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);p.res(m.result)}};
await new Promise(r=>ws.onopen=r);await send("Page.enable");
await new Promise(r=>setTimeout(r,1500));
const s=await send("Page.captureScreenshot",{format:"png"});fs.writeFileSync(process.argv[2],Buffer.from(s.data,"base64"));console.log("SHOT",process.argv[2]);ws.close();})().catch(e=>console.log("ERR",e.message));
