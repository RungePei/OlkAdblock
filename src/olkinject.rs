use std::ffi::c_void;
use std::ptr;

type HANDLE = *mut c_void;

const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
const TH32CS_SNAPMODULE: u32 = 0x0000_0008;
const TH32CS_SNAPMODULE32: u32 = 0x0000_0010;
const PROCESS_ALL_ACCESS: u32 = 0x1F0FFF;
const MEM_COMMIT: u32 = 0x1000;
const MEM_RESERVE: u32 = 0x2000;
const PAGE_READWRITE: u32 = 0x04;

#[repr(C)]
struct PROCESSENTRY32W {
    dw_size: u32,
    cnt_usage: u32,
    th32_process_id: u32,
    th32_default_heap_id: usize,
    th32_module_id: u32,
    cnt_threads: u32,
    th32_parent_process_id: u32,
    pc_pri_class_base: i32,
    dw_flags: u32,
    sz_exe_file: [u16; 260],
}

#[repr(C)]
struct MODULEENTRY32W {
    dw_size: u32,
    th32_module_id: u32,
    th32_process_id: u32,
    glblcnt_usage: u32,
    proccnt_usage: u32,
    mod_base_addr: *mut u8,
    mod_base_size: u32,
    h_module: *mut c_void,
    sz_module: [u16; 256],
    sz_exe_path: [u16; 260],
}

extern "system" {
    fn CreateToolhelp32Snapshot(flags: u32, pid: u32) -> HANDLE;
    fn Process32FirstW(snap: HANDLE, entry: *mut PROCESSENTRY32W) -> i32;
    fn Process32NextW(snap: HANDLE, entry: *mut PROCESSENTRY32W) -> i32;
    fn Module32FirstW(snap: HANDLE, entry: *mut MODULEENTRY32W) -> i32;
    fn Module32NextW(snap: HANDLE, entry: *mut MODULEENTRY32W) -> i32;
    fn OpenProcess(access: u32, inherit: i32, pid: u32) -> HANDLE;
    fn VirtualAllocEx(h: HANDLE, addr: *mut c_void, size: usize, alloc: u32, prot: u32) -> *mut c_void;
    fn WriteProcessMemory(h: HANDLE, addr: *mut c_void, buf: *const c_void, size: usize, written: *mut usize) -> i32;
    fn GetModuleHandleW(name: *const u16) -> HANDLE;
    fn GetProcAddress(h: HANDLE, name: *const u8) -> *mut c_void;
    fn CreateRemoteThread(h: HANDLE, attr: *mut c_void, stack: usize, start: *mut c_void, param: *mut c_void, flags: u32, tid: *mut u32) -> HANDLE;
    fn WaitForSingleObject(h: HANDLE, ms: u32) -> u32;
    fn GetExitCodeThread(h: HANDLE, code: *mut u32) -> i32;
    fn CloseHandle(h: HANDLE) -> i32;
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn valid(h: HANDLE) -> bool {
    !h.is_null() && h as usize != usize::MAX && h as usize != 0xFFFF_FFFF_FFFF_FFFF
}

pub fn find_all_olk() -> Vec<u32> {
    let mut out = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if !valid(snap) {
            return out;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.dw_size = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(snap, &mut e) != 0 {
            loop {
                let name = String::from_utf16_lossy(&e.sz_exe_file)
                    .trim_end_matches('\0')
                    .to_lowercase();
                if name == "olk.exe" {
                    out.push(e.th32_process_id);
                }
                if Process32NextW(snap, &mut e) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
    }
    out
}

pub fn find_olk() -> Option<u32> {
    find_all_olk().into_iter().min()
}

pub fn is_loaded(pid: u32, dll_name: &str) -> bool {
    let target = dll_name.to_lowercase();
    unsafe {
        for _ in 0..3 {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid);
            if !valid(snap) {
                std::thread::sleep(std::time::Duration::from_millis(10));
                continue;
            }
            let mut me: MODULEENTRY32W = std::mem::zeroed();
            me.dw_size = std::mem::size_of::<MODULEENTRY32W>() as u32;
            let mut found = false;
            if Module32FirstW(snap, &mut me) != 0 {
                loop {
                    let name = String::from_utf16_lossy(&me.sz_module)
                        .trim_end_matches('\0')
                        .to_lowercase();
                    if name == target {
                        found = true;
                        break;
                    }
                    if Module32NextW(snap, &mut me) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
            if found {
                return true;
            }
            return false;
        }
    }
    false
}

pub fn inject(pid: u32, dll: &str) -> Result<u32, String> {
    unsafe {
        let h = OpenProcess(PROCESS_ALL_ACCESS, 0, pid);
        if !valid(h) {
            return Err("OpenProcess failed".into());
        }
        let wd = wide(dll);
        let bytes = wd.len() * 2;
        let mem = VirtualAllocEx(h, ptr::null_mut(), bytes, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
        if mem.is_null() {
            CloseHandle(h);
            return Err("VirtualAllocEx failed".into());
        }
        let mut wrote: usize = 0;
        if WriteProcessMemory(h, mem, wd.as_ptr() as *const c_void, bytes, &mut wrote) == 0 {
            CloseHandle(h);
            return Err("WriteProcessMemory failed".into());
        }
        let k32 = GetModuleHandleW(wide("kernel32.dll").as_ptr());
        let load = GetProcAddress(k32, b"LoadLibraryW\0".as_ptr());
        if load.is_null() {
            CloseHandle(h);
            return Err("GetProcAddress LoadLibraryW failed".into());
        }
        let mut tid: u32 = 0;
        let th = CreateRemoteThread(h, ptr::null_mut(), 0, load, mem, 0, &mut tid);
        if !valid(th) {
            CloseHandle(h);
            return Err("CreateRemoteThread failed".into());
        }
        WaitForSingleObject(th, 8000);
        let mut code: u32 = 0;
        GetExitCodeThread(th, &mut code);
        CloseHandle(th);
        CloseHandle(h);
        if code != 0 {
            Ok(code)
        } else {
            Err("LoadLibraryW returned 0".into())
        }
    }
}

/// 该 pid 是否已有子进程（约 12ms，仅注入时调用一次）。
pub fn has_child(pid: u32) -> bool {
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if !valid(snap) {
            return false;
        }
        let mut e: PROCESSENTRY32W = std::mem::zeroed();
        e.dw_size = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut found = false;
        if Process32FirstW(snap, &mut e) != 0 {
            loop {
                if e.th32_parent_process_id == pid {
                    found = true;
                    break;
                }
                if Process32NextW(snap, &mut e) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
        found
    }
}
