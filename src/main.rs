#![windows_subsystem = "windows"]

mod cdp;
mod config;
mod core;
mod etw;
mod hide;
mod icon_rgba;
mod log;
mod olkinject;
mod procs;
mod winutil;

use std::ffi::c_void;
use std::ptr;

use tray_icon::menu::{Menu, MenuEvent, MenuItem};
use tray_icon::{Icon, TrayIconBuilder};

type HANDLE = *mut c_void;

#[repr(C)]
struct POINT {
    x: i32,
    y: i32,
}

#[repr(C)]
struct MSG {
    hwnd: *mut c_void,
    message: u32,
    wparam: usize,
    lparam: isize,
    time: u32,
    pt: POINT,
}

const ERROR_ALREADY_EXISTS: u32 = 183;

extern "system" {
    fn CreateMutexW(attr: *mut c_void, initial: i32, name: *const u16) -> HANDLE;
    fn GetLastError() -> u32;
    fn GetMessageW(msg: *mut MSG, hwnd: *mut c_void, min: u32, max: u32) -> i32;
    fn TranslateMessage(msg: *const MSG) -> i32;
    fn DispatchMessageW(msg: *const MSG) -> isize;
    fn AttachConsole(dwProcessId: u32) -> i32;
    fn AllocConsole() -> i32;
}

#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(
        hwnd: *mut c_void,
        op: *const u16,
        file: *const u16,
        params: *const u16,
        dir: *const u16,
        show: i32,
    ) -> *mut c_void;
}

/// 若当前不是管理员，用 UAC 重新以管理员身份拉起自己（清单已声明 requireAdministrator，通常不会走到这里，
/// 作为兜底）。返回 true 表示已成功拉起新进程，调用方应直接退出。
fn relaunch_elevated() -> bool {
    if crate::etw::is_elevated() {
        return false;
    }
    let exe = match std::env::current_exe() {
        Ok(p) => p,
        Err(_) => return false,
    };
    let mut params = String::new();
    for (i, a) in std::env::args().enumerate().skip(1) {
        if i > 1 {
            params.push(' ');
        }
        if a.contains(' ') {
            params.push('"');
            params.push_str(&a);
            params.push('"');
        } else {
            params.push_str(&a);
        }
    }
    let op = wide("runas");
    let fe = wide(&exe.to_string_lossy());
    let fp = wide(&params);
    let r = unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            op.as_ptr(),
            fe.as_ptr(),
            fp.as_ptr(),
            ptr::null(),
            1,
        )
    };
    (r as isize) > 32
}

/// 以 GUI 子系统运行（无黑框）；仅当带 --diagnose/--etw-test/--console 时挂回控制台以便看输出。
fn ensure_console_if_stdout_mode() {
    unsafe {
        if AttachConsole(0xFFFF_FFFF) == 0 {
            let _ = AllocConsole();
        }
    }
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[link(name = "user32")]
extern "system" {
    fn MessageBoxW(hwnd: *mut c_void, text: *const u16, caption: *const u16, utype: u32) -> i32;
}

const MB_YESNO: u32 = 0x4;
const MB_ICONQUESTION: u32 = 0x20;
const MB_SETFOREGROUND: u32 = 0x10000;
const IDYES: i32 = 6;

/// 询问用户是否现在启动/重启 Outlook 以启用广告拦截。
fn ask_start_outlook() -> bool {
    let text = wide("是否现在启动（或重启）Outlook 并启用广告拦截？\n\n若 Outlook 已在运行，会被重启以接管广告过滤。");
    let cap = wide("OlkAdblock");
    unsafe {
        MessageBoxW(
            ptr::null_mut(),
            text.as_ptr(),
            cap.as_ptr(),
            MB_YESNO | MB_ICONQUESTION | MB_SETFOREGROUND,
        ) == IDYES
    }
}

/// 启动 Outlook；若已在运行则请求重启（以抢注入窗口）。
fn do_open_outlook() {
    if procs::find_all_olk().is_empty() {
        core::open_outlook_prearmed();
    } else {
        core::request_restart();
    }
}

fn make_icon() -> Icon {
    Icon::from_rgba(
        icon_rgba::ICON_RGBA.to_vec(),
        icon_rgba::ICON_W,
        icon_rgba::ICON_H,
    )
    .expect("icon")
}

fn run_diagnose(cfg: &config::Config) {
    println!("OlkAdblock diagnose");
    println!("data_dir = {}", log::data_dir().display());
    println!("debug_port = {}", cfg.debug_port);
    let olk = olkinject::find_all_olk();
    println!("olk pids = {:?}", olk);
    for pid in &olk {
        println!("  pid {} olk_hook loaded = {}", pid, olkinject::is_loaded(*pid, "olk_hook.dll"));
    }
    println!("port_up = {}", cdp::port_up(cfg.debug_port));
    if let Ok(v) = cdp::http_get(cfg.debug_port, "/json/version") {
        println!("json/version = {}", v);
    }
    if let Ok(l) = cdp::http_get(cfg.debug_port, "/json/list") {
        if let Ok(arr) = serde_json::from_str::<serde_json::Value>(&l) {
            if let Some(a) = arr.as_array() {
                for t in a {
                    println!(
                        "  target type={} url={}",
                        t.get("type").and_then(|x| x.as_str()).unwrap_or(""),
                        t.get("url").and_then(|x| x.as_str()).unwrap_or("")
                    );
                }
            }
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let autostart = args.iter().any(|a| a == "--autostart");
    let diagnose = args.iter().any(|a| a == "--diagnose");
    let open_outlook = args.iter().any(|a| a == "--open-outlook");

    // 要求以管理员权限启动：非管理员则用 UAC 重新拉起自己（清单也声明了 requireAdministrator）。
    if !crate::etw::is_elevated() {
        if relaunch_elevated() {
            return;
        }
    }
    if diagnose || args.iter().any(|a| a == "--etw-test" || a == "--console") {
        ensure_console_if_stdout_mode();
    }

    // ETW 自检（需管理员）：启动会话 6 秒后停止，用于验证提权下 ETW 是否可用
    if args.iter().any(|a| a == "--etw-test") {
        let _ = std::fs::create_dir_all(log::data_dir().join("logs"));
        log::log("etw-test: start");
        let started = crate::etw::try_start().is_some();
        log::log(&format!(
            "etw-test: {}",
            if started { "STARTED ok" } else { "NOT started" }
        ));
        std::thread::sleep(std::time::Duration::from_secs(6));
        etw::stop();
        log::log("etw-test: stopped");
        return;
    }

    // 单实例
    let name = wide("Global\\OlkAdblock_Singleton");
    let h = unsafe { CreateMutexW(ptr::null_mut(), 1, name.as_ptr()) };
    if h.is_null() {
        eprintln!("CreateMutexW failed");
        return;
    }
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS && !diagnose {
        eprintln!("OlkAdblock already running");
        return;
    }

    let mut cfg = config::load_or_create();
    log::log(&format!(
        "==== OlkAdblock start autostart={} ====",
        autostart
    ));

    if diagnose {
        run_diagnose(&cfg);
        return;
    }

    // core 线程
    let core_cfg = cfg.clone();
    std::thread::spawn(move || core::run(core_cfg));

    // 安装器/命令行：立即打开 Outlook（若已在运行则重启）。--open-outlook 由安装程序使用。
    if open_outlook {
        std::thread::spawn(|| {
            if procs::find_all_olk().is_empty() {
                core::open_outlook_prearmed();
            } else {
                core::request_restart();
            }
        });
    }

    // 托盘（main 线程）
    let menu = Menu::new();
    let mi_status = MenuItem::new("状态：运行中", false, None);
    let mi_open = MenuItem::new("打开 Outlook", true, None);
    let mi_pause = MenuItem::new("暂停守护", true, None);
    let mi_cfg = MenuItem::new("打开配置文件", true, None);
    let mi_dir = MenuItem::new("打开数据目录", true, None);
    let auto_on = winutil::autostart_enabled();
    let mi_auto = MenuItem::new(
        if auto_on { "开机自启：开" } else { "开机自启：关" },
        true,
        None,
    );
    let mi_quit = MenuItem::new("退出", true, None);
    let _ = menu.append(&mi_status);
    let _ = menu.append(&mi_open);
    let _ = menu.append(&mi_pause);
    let _ = menu.append(&mi_cfg);
    let _ = menu.append(&mi_dir);
    let _ = menu.append(&mi_auto);
    let _ = menu.append(&mi_quit);

    let tray = TrayIconBuilder::new()
        .with_menu(Box::new(menu))
        .with_tooltip("OlkAdblock")
        .with_icon(make_icon())
        .build();

    let tray = match tray {
        Ok(t) => t,
        Err(e) => {
            log::log(&format!("tray build failed: {e:?}"));
            eprintln!("tray build failed: {e:?}");
            return;
        }
    };
    log::log("tray created");

    // 交互式启动：询问是否启动/重启 Outlook（自启/安装器模式跳过）
    if !open_outlook && !autostart && cfg.prompt_start_outlook && ask_start_outlook() {
        std::thread::spawn(do_open_outlook);
    }

    let open_id = mi_open.id().clone();
    let pause_id = mi_pause.id().clone();
    let cfg_id = mi_cfg.id().clone();
    let dir_id = mi_dir.id().clone();
    let auto_id = mi_auto.id().clone();
    let quit_id = mi_quit.id().clone();

    loop {
        unsafe {
            let mut msg: MSG = std::mem::zeroed();
            let r = GetMessageW(&mut msg, ptr::null_mut(), 0, 0);
            if r == 0 || r == -1 {
                break;
            }
            let _ = TranslateMessage(&msg);
            let _ = DispatchMessageW(&msg);
        }
        while let Ok(ev) = MenuEvent::receiver().try_recv() {
            if ev.id == quit_id {
                log::log("quit clicked");
                drop(tray);
                etw::stop();
                log::log("==== OlkAdblock exit ====");
                return;
            } else if ev.id == open_id {
                log::log("menu: open outlook");
                if procs::find_all_olk().is_empty() {
                    core::open_outlook_prearmed();
                } else {
                    core::request_restart();
                }
            } else if ev.id == cfg_id {
                let _ = std::fs::create_dir_all(log::data_dir());
                let p = log::data_dir().join("config.json");
                let ps = p.to_string_lossy().to_string();
                log::log("menu: open config");
                winutil::open_path("notepad.exe", Some(&ps));
            } else if ev.id == dir_id {
                let ds = log::data_dir().to_string_lossy().to_string();
                log::log("menu: open data dir");
                winutil::open_path(&ds, None);
            } else if ev.id == pause_id {
                let p = core::toggle_paused();
                let _ = mi_pause.set_text(if p { "恢复守护" } else { "暂停守护" });
                log::log(&format!("menu: pause={}", p));
                if !p && cfg.prompt_start_outlook && ask_start_outlook() {
                    std::thread::spawn(do_open_outlook);
                }
            } else if ev.id == auto_id {
                let now_on = !winutil::autostart_enabled();
                let ok = winutil::set_autostart(now_on);
                cfg.autostart = now_on;
                config::save(&cfg);
                let _ = mi_auto.set_text(if ok && now_on {
                    "开机自启：开"
                } else {
                    "开机自启：关"
                });
                log::log(&format!("menu: autostart={} ok={}", now_on, ok));
            }
        }
    }

    log::log("==== OlkAdblock exit (loop end) ====");
}
