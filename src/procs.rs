//! 轻量进程枚举：单次 NtQuerySystemInformation(SystemProcessInformation)。
//! 本机实测比 Toolhelp32 快约 2 倍（~6ms vs ~12ms），用于轮询 olk.exe。

use std::collections::HashSet;
use std::ffi::c_void;
use std::ptr;

#[link(name = "ntdll")]
extern "system" {
    fn NtQuerySystemInformation(class: u32, info: *mut c_void, len: u32, ret: *mut u32) -> i32;
}

const SYSTEM_PROCESS_INFORMATION: u32 = 5;
const STATUS_INFO_LENGTH_MISMATCH: u32 = 0xC000_0004;

const OFF_NEXT: usize = 0x00;
const OFF_IMAGENAME: usize = 0x38; // UNICODE_STRING {Length, MaximumLength, Buffer@0x40}
const OFF_IMGBUF: usize = 0x40;
const OFF_PID: usize = 0x50;
const OFF_PPID: usize = 0x58;

unsafe fn rd_u32(p: *const u8) -> u32 {
    ptr::read_unaligned(p as *const u32)
}
unsafe fn rd_u16(p: *const u8) -> u16 {
    ptr::read_unaligned(p as *const u16)
}
unsafe fn rd_usize(p: *const u8) -> usize {
    ptr::read_unaligned(p as *const usize)
}

/// 一次快照遍历所有进程，回调 (pid, ppid, 映像基本名)。
fn each<F: FnMut(u32, u32, &str)>(mut f: F) {
    let mut size: u32 = 512 * 1024;
    loop {
        let mut buf = vec![0u8; size as usize];
        let mut ret: u32 = 0;
        let st = unsafe {
            NtQuerySystemInformation(
                SYSTEM_PROCESS_INFORMATION,
                buf.as_mut_ptr() as *mut c_void,
                size,
                &mut ret,
            )
        };
        if (st as u32) == STATUS_INFO_LENGTH_MISMATCH {
            let want = if ret > size { ret + 131072 } else { size * 2 };
            size = want.min(64 * 1024 * 1024);
            continue;
        }
        if st < 0 {
            return;
        }
        let base = buf.as_ptr();
        let mut off = 0usize;
        loop {
            if off + OFF_PPID + 8 > buf.len() {
                break;
            }
            let next = unsafe { rd_u32(base.add(off + OFF_NEXT)) } as usize;
            let len = unsafe { rd_u16(base.add(off + OFF_IMAGENAME)) } as usize;
            let namep = unsafe { rd_usize(base.add(off + OFF_IMGBUF)) } as *const u16;
            let pid = unsafe { rd_usize(base.add(off + OFF_PID)) } as u32;
            let ppid = unsafe { rd_usize(base.add(off + OFF_PPID)) } as u32;
            if !namep.is_null() && len >= 2 {
                let slice = unsafe { std::slice::from_raw_parts(namep, len / 2) };
                let name = String::from_utf16_lossy(slice);
                let base_name = name.rsplit('\\').next().unwrap_or(&name);
                f(pid, ppid, base_name);
            }
            if next == 0 {
                break;
            }
            off += next;
        }
        return;
    }
}

/// 返回所有 olk.exe 的 PID（按映像名，大小写不敏感）。
pub fn find_all_olk() -> Vec<u32> {
    let mut out = Vec::new();
    each(|pid, _ppid, name| {
        if name.eq_ignore_ascii_case("olk.exe") {
            out.push(pid);
        }
    });
    out
}

/// 返回 `pids` 中那些已经拥有 msedgewebview2.exe 子进程的父 PID
/// （= 该父进程的 WebView2 环境已建立）。
pub fn parents_with_webview(pids: &[u32]) -> HashSet<u32> {
    let set: HashSet<u32> = pids.iter().copied().collect();
    let mut out = HashSet::new();
    each(|_pid, ppid, name| {
        if name.eq_ignore_ascii_case("msedgewebview2.exe") && set.contains(&ppid) {
            out.insert(ppid);
        }
    });
    out
}
