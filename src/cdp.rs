use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::Duration;

use serde_json::{json, Value};
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{connect, Message, WebSocket};

pub struct Cdp {
    ws: WebSocket<MaybeTlsStream<TcpStream>>,
    id: u64,
}

/// 简单 HTTP GET（CDP 调试端点是明文 HTTP，仅本机回环）。
pub fn http_get(port: u16, path: &str) -> Result<String, String> {
    let mut s = TcpStream::connect(("127.0.0.1", port)).map_err(|e| format!("connect: {e}"))?;
    let _ = s.set_read_timeout(Some(Duration::from_millis(1500)));
    let req = format!(
        "GET {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nConnection: close\r\n\r\n",
        path, port
    );
    s.write_all(req.as_bytes()).map_err(|e| format!("write: {e}"))?;
    let mut buf: Vec<u8> = Vec::new();
    let mut tmp = [0u8; 8192];
    loop {
        match s.read(&mut tmp) {
            Ok(0) => break,
            Ok(n) => {
                buf.extend_from_slice(&tmp[..n]);
                // 判断响应是否已完整，完整则立即结束，避免等超时
                let txt = String::from_utf8_lossy(&buf);
                if let Some(idx) = txt.find("\r\n\r\n") {
                    let header = txt[..idx].to_lowercase();
                    let body = &txt[idx + 4..];
                    if header.contains("content-length:") {
                        let cl = header
                            .split("content-length:")
                            .nth(1)
                            .and_then(|x| x.trim_start().split(|c: char| c == '\r' || c == '\n' || c == ';' || c == ' ').next())
                            .and_then(|x| x.trim().parse::<usize>().ok());
                        if let Some(cl) = cl {
                            if body.len() >= cl {
                                break;
                            }
                        }
                    }
                    if header.contains("transfer-encoding: chunked")
                        && (body.ends_with("0\r\n\r\n") || body.contains("\r\n0\r\n\r\n"))
                    {
                        break;
                    }
                }
            }
            Err(e)
                if e.kind() == std::io::ErrorKind::WouldBlock
                    || e.kind() == std::io::ErrorKind::TimedOut =>
            {
                break;
            }
            Err(e) => return Err(format!("read: {e}")),
        }
    }
    if buf.is_empty() {
        return Err("empty response".to_string());
    }
    let text = String::from_utf8_lossy(&buf).to_string();
    let idx = text.find("\r\n\r\n").ok_or_else(|| "no header end".to_string())?;
    let header = text[..idx].to_lowercase();
    let body = &text[idx + 4..];
    if header.contains("transfer-encoding: chunked") {
        Ok(decode_chunked(body))
    } else {
        Ok(body.to_string())
    }
}

fn decode_chunked(body: &str) -> String {
    let mut out = String::new();
    let bytes = body.as_bytes();
    let mut i = 0usize;
    loop {
        // read hex size line
        let mut j = i;
        while j + 1 < bytes.len() && !(bytes[j] == b'\r' && bytes[j + 1] == b'\n') {
            j += 1;
        }
        if j + 1 >= bytes.len() {
            break;
        }
        let size_str = std::str::from_utf8(&bytes[i..j]).unwrap_or("0").trim();
        let size = usize::from_str_radix(size_str.split(';').next().unwrap_or("0"), 16).unwrap_or(0);
        i = j + 2;
        if size == 0 {
            break;
        }
        let end = (i + size).min(bytes.len());
        out.push_str(&String::from_utf8_lossy(&bytes[i..end]));
        i = end + 2; // skip trailing CRLF
    }
    out
}

pub fn port_up(port: u16) -> bool {
    http_get(port, "/json/version").is_ok()
}

impl Cdp {
    pub fn connect(ws_url: &str) -> Result<Cdp, String> {
        let (ws, _resp) = connect(ws_url).map_err(|e| format!("ws connect: {e}"))?;
        if let MaybeTlsStream::Plain(tcp) = ws.get_ref() {
            let _ = tcp.set_read_timeout(Some(Duration::from_millis(4000)));
        }
        Ok(Cdp { ws, id: 0 })
    }

    pub fn call(&mut self, method: &str, params: Value) -> Result<Value, String> {
        self.id += 1;
        let id = self.id;
        let msg = json!({"id": id, "method": method, "params": params}).to_string();
        self.ws
            .send(Message::Text(msg.into()))
            .map_err(|e| format!("ws send: {e}"))?;
        loop {
            match self.ws.read() {
                Ok(Message::Text(t)) => {
                    let v: Value = match serde_json::from_str(t.as_str()) {
                        Ok(v) => v,
                        Err(_) => continue,
                    };
                    if v.get("id").and_then(|x| x.as_u64()) == Some(id) {
                        if let Some(err) = v.get("error") {
                            return Err(format!("cdp error: {err}"));
                        }
                        return Ok(v.get("result").cloned().unwrap_or(Value::Null));
                    }
                    // 其它事件，忽略
                }
                Ok(Message::Ping(p)) => {
                    let _ = self.ws.send(Message::Pong(p));
                }
                Ok(Message::Close(_)) => return Err("ws closed".into()),
                Ok(_) => {}
                Err(e) => return Err(format!("ws read: {e}")),
            }
        }
    }
}

fn pick_page(list: &Value) -> Option<(String, String)> {
    let arr = list.as_array()?;
    let mut fallback: Option<(String, String)> = None;
    for it in arr {
        if it.get("type").and_then(|v| v.as_str()) != Some("page") {
            continue;
        }
        let url = it.get("url").and_then(|v| v.as_str()).unwrap_or("");
        let ws = it
            .get("webSocketDebuggerUrl")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if ws.is_empty() {
            continue;
        }
        if !url.contains("outlook.office.com") {
            continue;
        }
        let matched = url.contains("/mail")
            || url.contains("/calendar")
            || url.contains("/people")
            || url.contains("outlook.office.com");
        let pair = (url.to_string(), ws.to_string());
        if matched {
            return Some(pair);
        }
        if fallback.is_none() {
            fallback = Some(pair);
        }
    }
    fallback
}

/// 连接页面 target，注册持久隐藏脚本并立即执行一次。
pub fn attach_and_hide(
    port: u16,
    block_ads: bool,
    ad_domains: &[String],
) -> Result<Cdp, String> {
    let body = http_get(port, "/json/list")?;
    let list: Value = serde_json::from_str(&body).map_err(|e| format!("json list: {e}"))?;
    let (url, ws_url) = pick_page(&list).ok_or_else(|| "no outlook page target".to_string())?;
    let mut c = Cdp::connect(&ws_url)?;
    c.call("Page.enable", json!({}))?;
    c.call("Runtime.enable", json!({}))?;
    // 网络层拦截广告域名（在页面内部直接拦，不碰邮件域名）。
    if block_ads && !ad_domains.is_empty() {
        if let Err(e) = c.call("Network.enable", json!({})) {
            crate::log::log(&format!("net-block enable err: {e}"));
        } else {
            let urls: Vec<String> = ad_domains
                .iter()
                .map(|d| {
                    let d = d.trim();
                    if d.contains('*') {
                        d.to_string()
                    } else {
                        format!("*{}*", d)
                    }
                })
                .collect();
            match c.call("Network.setBlockedURLs", json!({ "urls": urls })) {
                Ok(_) => crate::log::log(&format!("net-block: {} ad patterns set", urls.len())),
                Err(e) => crate::log::log(&format!("net-block setBlockedURLs err: {e}")),
            }
        }
    }
    let script = crate::hide::script();
    c.call(
        "Page.addScriptToEvaluateOnNewDocument",
        json!({"source": script}),
    )?;
    let r = c.call(
        "Runtime.evaluate",
        json!({"expression": script, "returnByValue": true}),
    )?;
    crate::log::log(&format!("attached url={} eval={}", url, r));
    Ok(c)
}
