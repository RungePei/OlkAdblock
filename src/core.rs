use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use crossbeam_channel::Receiver;

use crate::{cdp, config::Config, log, olkinject, procs, winutil};

/// 无 olk 时等待：被 ETW 的进程创建事件立即唤醒；超时 d 后照常返回。
/// 本版本已取消轮询回退，ETW 是唯一的进程发现通道。
fn idle_wait(rx: &Receiver<()>, d: Duration) {
    while rx.try_recv().is_ok() {}
    let _ = rx.recv_timeout(d);
}

pub static PAUSED: AtomicBool = AtomicBool::new(false);
static INJECT_BUSY: AtomicBool = AtomicBool::new(false);

pub fn set_paused(v: bool) {
    PAUSED.store(v, Ordering::SeqCst);
}
pub fn is_paused() -> bool {
    PAUSED.load(Ordering::SeqCst)
}
pub fn toggle_paused() -> bool {
    let v = !is_paused();
    set_paused(v);
    v
}

static FORCE_RESTART: AtomicBool = AtomicBool::new(false);
pub fn request_restart() {
    FORCE_RESTART.store(true, Ordering::SeqCst);
}

/// 托盘「打开 Outlook」：先启动 prearm 线程抢注入，再拉起 Outlook（避免晚注入）。
pub fn open_outlook_prearmed() {
    let dll = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("olk_hook.dll")))
        .map(|p| p.to_string_lossy().to_string());
    match dll {
        Some(d) => {
            let h = std::thread::spawn(move || {
                prearm(&d, 20000);
            });
            let _ = winutil::start_outlook();
            let _ = h.join();
        }
        None => {
            let _ = winutil::start_outlook();
        }
    }
}

fn try_inject(pid: u32, dll: &str) -> Option<Result<u32, String>> {
    if INJECT_BUSY.swap(true, Ordering::SeqCst) {
        return None;
    }
    let r = olkinject::inject(pid, dll);
    INJECT_BUSY.store(false, Ordering::SeqCst);
    Some(r)
}

/// 紧循环（<1ms 周期）枚举 olk.exe，一出现且未加载即注入。启动 Outlook 之前埋好。
fn prearm(dll: &str, max_ms: u64) -> bool {
    let t0 = Instant::now();
    let limit = Duration::from_millis(max_ms);
    loop {
        for pid in procs::find_all_olk() {
            if olkinject::is_loaded(pid, "olk_hook.dll") {
                return true;
            }
            if let Some(Ok(hm)) = try_inject(pid, dll) {
                log::log(&format!("prearm: inject ok pid={} hmod={:#x}", pid, hm));
                return true;
            }
        }
        if t0.elapsed() >= limit {
            log::log("prearm: timeout");
            return false;
        }
        std::hint::spin_loop();
    }
}

pub fn run(cfg: Config) {
    let dll = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.join("olk_hook.dll")));
    let dll_s = match dll {
        Some(p) => p.to_string_lossy().to_string(),
        None => {
            log::log("core: cannot resolve exe dir");
            return;
        }
    };
    let port = cfg.debug_port;
    let idle = Duration::from_millis(cfg.idle_poll_ms.max(5)); // 无 olk 时的轮询
    let health_ms = cfg.health_poll_ms.max(300);
    let port_check_iv = Duration::from_millis(300); // 端口探测节奏（避免高频 HTTP）
    let boot = Duration::from_millis(8); // 有未注入的 olk：抢注入窗口
    let relax = Duration::from_millis(150); // 已注入、等 WebView2 环境
    let steady = Duration::from_millis(1000); // 已附加：低频保活
    // 早注入（注入时无子进程）→ 给足时间等端口（冷启可能 30-80s）；
    // 晚注入（注入时已有子进程=WebView2 已起，钩子错过环境创建）→ 立即重启抢窗口。
    let early_secs: u64 = 180;

    let mut session: Option<cdp::Cdp> = None;
    // ETW 事件驱动（必需，需管理员）。已取消轮询回退：拿不到 ETW 就报错退出。
    let _ = cfg.use_etw;
    let etw_rx: Receiver<()> = loop {
        match crate::etw::try_start() {
            Some(r) => break r,
            None => {
                log::log("core: 未能启用 ETW（需要管理员权限），本版本无轮询回退，3s 后重试");
                std::thread::sleep(Duration::from_secs(3));
            }
        }
    };
    let mut first_seen: Option<Instant> = None;
    let mut last_restart: Option<Instant> = None;
    let mut attempts: HashMap<u32, Instant> = HashMap::new();
    let mut loaded: HashSet<u32> = HashSet::new();
    let mut late: HashSet<u32> = HashSet::new();
    let mut child_seen: HashMap<u32, Instant> = HashMap::new();
    let mut last_health = Instant::now();
    let mut last_port_check = Instant::now() - Duration::from_secs(10);
    let mut running_logged = false;
    let mut port_ever_up = false;
    let mut restart_count: u32 = 0;

    log::log(&format!(
        "core start dll={} port={} early_secs={}",
        dll_s, port, early_secs
    ));

    loop {
        if is_paused() {
            std::thread::sleep(Duration::from_millis(400));
            continue;
        }

        let pids = procs::find_all_olk();

        if pids.is_empty() {
            if session.is_some() || running_logged {
                log::log("olk closed -> idle");
            }
            session = None;
            running_logged = false;
            first_seen = None;
            attempts.clear();
            loaded.clear();
            late.clear();
            child_seen.clear();
            port_ever_up = false;
            restart_count = 0;
            idle_wait(&etw_rx, idle);
            continue;
        }

        // 托盘点「打开 Outlook」时强制重启（确保抢住注入窗口）
        if FORCE_RESTART.swap(false, Ordering::SeqCst) {
            restart_count += 1;
            log::log("restart requested (menu)");
            winutil::kill_olk();
            std::thread::sleep(Duration::from_millis(250));
            let dllc = dll_s.clone();
            let h = std::thread::spawn(move || prearm(&dllc, 20000));
            let _ = winutil::start_outlook();
            let _ = h.join();
            last_restart = Some(Instant::now());
            first_seen = None;
            attempts.clear();
            loaded.clear();
            late.clear();
            child_seen.clear();
            session = None;
            continue;
        }

        if first_seen.is_none() {
            first_seen = Some(Instant::now());
            log::log(&format!("olk present pids={:?}", pids));
        }

        // 快照一次：哪些 olk 已经拉起了 msedgewebview2 子进程（环境已建立）。
        let wv_parents = crate::procs::parents_with_webview(&pids);

        // 对尚未确认已加载的 olk 注入（每 pid 2s 限速；is_loaded 只在必要时查）
        for &pid in &pids {
            if loaded.contains(&pid) {
                continue;
            }
            if olkinject::is_loaded(pid, "olk_hook.dll") {
                loaded.insert(pid);
                continue;
            }
            let recent = attempts
                .get(&pid)
                .map(|t| t.elapsed() < Duration::from_secs(2))
                .unwrap_or(false);
            if !recent {
                match try_inject(pid, &dll_s) {
                    Some(Ok(hm)) => {
                        let is_late = wv_parents.contains(&pid);
                        if is_late {
                            late.insert(pid);
                        } else {
                            late.remove(&pid);
                        }
                        log::log(&format!(
                            "inject ok pid={} hmod={:#x} late={}",
                            pid, hm, is_late
                        ));
                        loaded.insert(pid);
                    }
                    Some(Err(e)) => log::log(&format!("inject err pid={}: {e}", pid)),
                    None => {}
                }
                attempts.insert(pid, Instant::now());
            }
        }
        attempts.retain(|p, _| pids.contains(p));
        loaded.retain(|p| pids.contains(p));
        late.retain(|p| pids.contains(p));

        // 端口探测：仅在没有活动会话时，且按 port_check_iv 节奏（HTTP 有成本）
        if session.is_none() && last_port_check.elapsed() >= port_check_iv {
            last_port_check = Instant::now();
            if cdp::port_up(port) {
                port_ever_up = true;
                match cdp::attach_and_hide(port, cfg.block_ads, &cfg.ad_block_domains) {
                    Ok(s) => {
                        session = Some(s);
                        running_logged = true;
                        last_health = Instant::now();
                        log::log("RUNNING: cdp attached + hide applied");
                    }
                    Err(e) => log::log(&format!("attach err: {e}")),
                }
            }
        }

        if session.is_some() {
            if last_health.elapsed() >= Duration::from_millis(health_ms) {
                let sc = crate::hide::script();
                let res = session.as_mut().unwrap().call(
                    "Runtime.evaluate",
                    serde_json::json!({ "expression": sc, "returnByValue": true }),
                );
                if let Err(e) = res {
                    log::log(&format!("evaluate err: {e}"));
                    session = None;
                    last_port_check = Instant::now() - Duration::from_secs(10);
                }
                last_health = Instant::now();
            }
            std::thread::sleep(steady);
        } else {
            let waited = first_seen.map(|t| t.elapsed()).unwrap_or_default();
            let all_loaded = pids.iter().all(|p| loaded.contains(p));
            let any_late = !late.is_empty();
            // 已加载的 olk 若已拉起 WebView2 子进程（env 已创建）却端口不通，
            // 说明钩子错过了 CreateEnv（注入偏晚）→ 必须重启抢窗口。
            let wv_parents = crate::procs::parents_with_webview(&pids);
            let mut env_too_long = false;
            for &pid in &pids {
                if !loaded.contains(&pid) {
                    continue;
                }
                if wv_parents.contains(&pid) {
                    let t = *child_seen.entry(pid).or_insert_with(Instant::now);
                    if t.elapsed() > Duration::from_secs(8) {
                        env_too_long = true;
                    }
                }
            }
            child_seen.retain(|p, _| pids.contains(p));
            let cooldown_ok = last_restart
                .map(|t| t.elapsed() > Duration::from_secs(4))
                .unwrap_or(true);
            let need_restart = all_loaded
                && cooldown_ok
                && ((any_late && restart_count < 6)
                    || (env_too_long && restart_count < 6)
                    || (!port_ever_up
                        && waited > Duration::from_secs(early_secs)
                        && restart_count < 3));
            if need_restart {
                restart_count += 1;
                log::log(&format!(
                    "restart #{} (late={} env_too_long={} waited={}s)",
                    restart_count,
                    any_late,
                    env_too_long,
                    waited.as_secs()
                ));
                winutil::kill_olk();
                std::thread::sleep(Duration::from_millis(250));
                let dllc = dll_s.clone();
                let h = std::thread::spawn(move || prearm(&dllc, 20000));
                let _ = winutil::start_outlook();
                let _ = h.join();
                last_restart = Some(Instant::now());
                first_seen = None;
                attempts.clear();
                loaded.clear();
                late.clear();
                child_seen.clear();
                session = None;
            } else {
                std::thread::sleep(if all_loaded { relax } else { boot });
            }
        }
    }
}


