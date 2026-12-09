use std::ffi::c_void;
use std::ptr;

type HANDLE = *mut c_void;

const PROCESS_TERMINATE: u32 = 0x0001;

extern "system" {
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> HANDLE;
    fn TerminateProcess(h: HANDLE, code: u32) -> i32;
    fn CloseHandle(h: HANDLE) -> i32;
    fn ShellExecuteW(
        hwnd: *mut c_void,
        op: *const u16,
        file: *const u16,
        params: *const u16,
        dir: *const u16,
        show: i32,
    ) -> *mut c_void;
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

pub fn kill_olk() {
    for pid in crate::olkinject::find_all_olk() {
        unsafe {
            let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if !h.is_null() {
                let _ = TerminateProcess(h, 1);
                let _ = CloseHandle(h);
            }
        }
    }
}

pub fn start_outlook() -> bool {
    let op = wide("open");
    let target = wide("shell:AppsFolder\\Microsoft.OutlookForWindows_8wekyb3d8bbwe!Microsoft.OutlookforWindows");
    let r = unsafe {
        ShellExecuteW(
            ptr::null_mut(),
            op.as_ptr(),
            target.as_ptr(),
            ptr::null(),
            ptr::null(),
            1,
        )
    };
    (r as usize) > 32
}

const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_VAL: &str = "OlkAdblock";

/// 是否已设置开机自启（HKCU Run，无需管理员/UAC）。
pub fn autostart_enabled() -> bool {
    std::process::Command::new("reg")
        .args(["query", RUN_KEY, "/v", RUN_VAL])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

/// 开启/关闭开机自启。开启时写入当前 exe 路径 + --autostart。
pub fn set_autostart(on: bool) -> bool {
    if on {
        let exe = match std::env::current_exe() {
            Ok(p) => p,
            Err(_) => return false,
        };
        let cmd = format!("\"{}\" --autostart", exe.display());
        std::process::Command::new("reg")
            .args(["add", RUN_KEY, "/v", RUN_VAL, "/t", "REG_SZ", "/d", &cmd, "/f"])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    } else {
        std::process::Command::new("reg")
            .args(["delete", RUN_KEY, "/v", RUN_VAL, "/f"])
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
}

/// 用 ShellExecute 打开文件/目录/程序。
pub fn open_path(file: &str, params: Option<&str>) -> bool {
    let op = wide("open");
    let f = wide(file);
    let r = unsafe {
        match params {
            Some(p) => {
                let pp = wide(p);
                ShellExecuteW(ptr::null_mut(), op.as_ptr(), f.as_ptr(), pp.as_ptr(), ptr::null(), 1)
            }
            None => ShellExecuteW(ptr::null_mut(), op.as_ptr(), f.as_ptr(), ptr::null(), ptr::null(), 1),
        }
    };
    (r as usize) > 32
}
