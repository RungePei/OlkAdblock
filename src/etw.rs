//! ETW 进程事件监听（可选，需管理员）。
//! 启用 NT Kernel Logger 的 EVENT_TRACE_FLAG_PROCESS，实时回调里只发一个“poke”信号，
//! 由 core 立刻扫描 olk.exe —— 回调不解析事件内容，避免结构体布局风险。
//! 非管理员会 StartTraceW 返回 access denied，自动回退到普通轮询。

use std::ffi::c_void;
use std::sync::{Mutex, OnceLock};

use crossbeam_channel::{bounded, Receiver, Sender};
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::WIN32_ERROR;
use windows::Win32::System::Diagnostics::Etw::{
    CloseTrace, ControlTraceW, OpenTraceW, ProcessTrace, StartTraceW, CONTROLTRACE_HANDLE,
    EVENT_RECORD, EVENT_TRACE_CONTROL_STOP, EVENT_TRACE_FLAG_PROCESS, EVENT_TRACE_LOGFILEW,
    EVENT_TRACE_LOGFILEW_0, EVENT_TRACE_LOGFILEW_1, EVENT_TRACE_PROPERTIES,
    EVENT_TRACE_REAL_TIME_MODE, KERNEL_LOGGER_NAMEW, PROCESSTRACE_HANDLE,
    PROCESS_TRACE_MODE_EVENT_RECORD, PROCESS_TRACE_MODE_REAL_TIME, WNODE_FLAG_TRACED_GUID,
};

static POKE: OnceLock<Sender<()>> = OnceLock::new();
static TRACE_HANDLE: Mutex<Option<CONTROLTRACE_HANDLE>> = Mutex::new(None);
static SESSION_HANDLE: Mutex<Option<PROCESSTRACE_HANDLE>> = Mutex::new(None);

const SESSION_NAME: &str = "NT Kernel Logger";

unsafe extern "system" fn on_event(_ev: *mut EVENT_RECORD) {
    if let Some(s) = POKE.get() {
        let _ = s.try_send(());
    }
}

// ---- 提权检测（原始 FFI） ----
#[repr(C)]
struct TOKEN_ELEVATION {
    token_is_elevated: u32,
}

#[link(name = "advapi32")]
extern "system" {
    fn OpenProcessToken(process: *mut c_void, access: u32, token: *mut *mut c_void) -> i32;
    fn GetTokenInformation(
        token: *mut c_void,
        class: i32,
        info: *mut c_void,
        len: u32,
        ret: *mut u32,
    ) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn GetCurrentProcess() -> *mut c_void;
    fn CloseHandle(h: *mut c_void) -> i32;
}

pub fn is_elevated() -> bool {
    unsafe {
        let mut tok: *mut c_void = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), 0x0008, &mut tok) == 0 {
            return false;
        }
        let mut elev = TOKEN_ELEVATION { token_is_elevated: 0 };
        let mut ret: u32 = 0;
        let ok = GetTokenInformation(
            tok,
            20, // TokenElevation
            &mut elev as *mut _ as *mut c_void,
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut ret,
        );
        CloseHandle(tok);
        ok != 0 && elev.token_is_elevated != 0
    }
}

/// 构造 EVENT_TRACE_PROPERTIES + 会话名缓冲区；返回 (Vec, 结构体指针)。
fn build_props(name: &str) -> (Vec<u8>, *mut EVENT_TRACE_PROPERTIES) {
    let name_u16: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    let base = std::mem::size_of::<EVENT_TRACE_PROPERTIES>();
    let total = base + name_u16.len() * 2;
    let mut buf = vec![0u8; total];
    let p = buf.as_mut_ptr() as *mut EVENT_TRACE_PROPERTIES;
    unsafe {
        (*p).Wnode.BufferSize = total as u32;
        (*p).Wnode.Flags = WNODE_FLAG_TRACED_GUID;
        (*p).Wnode.ClientContext = 1; // QPC
        (*p).LogFileMode = EVENT_TRACE_REAL_TIME_MODE;
        (*p).EnableFlags = EVENT_TRACE_FLAG_PROCESS;
        (*p).LoggerNameOffset = base as u32;
        let dst = buf.as_mut_ptr().add(base) as *mut u16;
        for (i, w) in name_u16.iter().enumerate() {
            *dst.add(i) = *w;
        }
    }
    (buf, p)
}

/// 尝试启动 ETW（需管理员）。成功返回 poke 接收端；失败返回 None（调用方回退轮询）。
pub fn try_start() -> Option<Receiver<()>> {
    if !is_elevated() {
        crate::log::log("etw: 非管理员，无法启用 ETW（需以管理员运行）");
        return None;
    }
    let (tx, rx) = bounded(1024);
    let _ = POKE.set(tx);

    let (_props_buf, props) = build_props(SESSION_NAME);
    let mut handle = CONTROLTRACE_HANDLE::default();
    let mut r: WIN32_ERROR = unsafe { StartTraceW(&mut handle, KERNEL_LOGGER_NAMEW, props) };
    if r.0 == 183 {
        // ERROR_ALREADY_EXISTS：上次异常退出残留的 NT Kernel Logger 会话，先停止再重试
        crate::log::log("etw: 检测到残留 NT Kernel Logger(183)，停止旧会话后重试");
        let (_b2, p2) = build_props(SESSION_NAME);
        unsafe {
            let _ = ControlTraceW(
                CONTROLTRACE_HANDLE::default(),
                KERNEL_LOGGER_NAMEW,
                p2,
                EVENT_TRACE_CONTROL_STOP,
            );
        }
        std::thread::sleep(std::time::Duration::from_millis(400));
        let mut h2 = CONTROLTRACE_HANDLE::default();
        r = unsafe { StartTraceW(&mut h2, KERNEL_LOGGER_NAMEW, props) };
        handle = h2;
    }
    if r.0 != 0 {
        crate::log::log(&format!("etw: StartTraceW 失败 code={}", r.0));
        return None;
    }

    let mut lf = EVENT_TRACE_LOGFILEW::default();
    lf.LoggerName = PWSTR(KERNEL_LOGGER_NAMEW.0 as *mut u16);
    lf.Anonymous1 = EVENT_TRACE_LOGFILEW_0 {
        ProcessTraceMode: PROCESS_TRACE_MODE_REAL_TIME | PROCESS_TRACE_MODE_EVENT_RECORD,
    };
    lf.Anonymous2 = EVENT_TRACE_LOGFILEW_1 {
        EventRecordCallback: Some(on_event),
    };
    let th: PROCESSTRACE_HANDLE = unsafe { OpenTraceW(&mut lf) };
    if th.Value == 0 || th.Value == u64::MAX {
        crate::log::log("etw: OpenTraceW 失败");
        return None;
    }

    *TRACE_HANDLE.lock().unwrap() = Some(handle);
    *SESSION_HANDLE.lock().unwrap() = Some(th);

    std::thread::spawn(move || {
        let arr = [th];
        let _ = unsafe { ProcessTrace(&arr, None, None) };
    });

    crate::log::log("etw: 已启用 NT Kernel Logger(EVENT_TRACE_FLAG_PROCESS)");
    Some(rx)
}

/// 停止 ETW 会话（退出时调用，避免残留全局 NT Kernel Logger）。
pub fn stop() {
    let th = SESSION_HANDLE.lock().unwrap().take();
    if let Some(th) = th {
        unsafe {
            let _ = CloseTrace(th);
        }
    }
    let handle = TRACE_HANDLE.lock().unwrap().take();
    if let Some(handle) = handle {
        let (_buf, props) = build_props(SESSION_NAME);
        unsafe {
            let _ = ControlTraceW(handle, KERNEL_LOGGER_NAMEW, props, EVENT_TRACE_CONTROL_STOP);
        }
    }
}

// 占位，避免未使用警告（PCWSTR 在部分分支用到）
#[allow(dead_code)]
fn _typecheck(_p: PCWSTR) {}
