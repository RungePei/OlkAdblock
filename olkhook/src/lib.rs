use std::ffi::c_void;
use std::fs::OpenOptions;
use std::io::Write;
use std::ptr;
use std::sync::atomic::{AtomicUsize, Ordering};

extern "system" {
    fn GetModuleHandleW(n: *const u16) -> *mut c_void;
    fn GetProcAddress(h: *mut c_void, n: *const u8) -> *mut c_void;
    fn VirtualProtect(a: *mut c_void, s: usize, n: u32, o: *mut u32) -> i32;
    fn VirtualAlloc(a: *mut c_void, s: usize, t: u32, p: u32) -> *mut c_void;
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn log_path() -> std::path::PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("OlkAdblock")
        .join("logs");
    let _ = std::fs::create_dir_all(&base);
    base.join("hook.log")
}

fn log(s: &str) {
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(log_path()) {
        let ts = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let _ = writeln!(f, "[{}] {}", ts, s);
    }
}

const EXTRA: &str = " --remote-debugging-port=9223 --no-sandbox --disable-features=msEdgeCorporateEdgeMode";
const COPY_LEN: usize = 16;
const PROLOGUE: [u8; 16] = [
    0x41, 0x57, 0x41, 0x56, 0x41, 0x54, 0x56, 0x57, 0x53, 0x48, 0x81, 0xEC, 0x38, 0x01, 0x00, 0x00,
];
static TRAMP: AtomicUsize = AtomicUsize::new(0);

type CreateEnvFn = unsafe extern "system" fn(usize, usize, usize, usize) -> i32;
type GetArgsFn = unsafe extern "system" fn(usize, *mut *const u16) -> i32;
type PutArgsFn = unsafe extern "system" fn(usize, *const u16) -> i32;

unsafe extern "system" fn hook_env(a: usize, b: usize, options: usize, handler: usize) -> i32 {
    log(&format!("CreateEnv CALLED options={:#x}", options));
    if options != 0 {
        let vt = *(options as *const usize) as *const usize;
        let get_fn: GetArgsFn = std::mem::transmute(*vt.add(3));
        let put_fn: PutArgsFn = std::mem::transmute(*vt.add(4));
        let mut p: *const u16 = ptr::null();
        let hr = get_fn(options, &mut p);
        let mut existing = String::new();
        if !p.is_null() {
            let mut i: isize = 0;
            loop {
                let c = *p.offset(i);
                if c == 0 {
                    break;
                }
                existing.push(char::from_u32(c as u32).unwrap_or('?'));
                i += 1;
                if i > 8000 {
                    break;
                }
            }
        }
        log(&format!("  get hr={:#x} existing={:?}", hr, existing));
        let mut nv = existing;
        nv.push_str(EXTRA);
        let w = wide(&nv);
        let phr = put_fn(options, w.as_ptr());
        log(&format!("  put hr={:#x} new_len={}", phr, nv.len()));
    } else {
        log("  options NULL");
    }
    let f: CreateEnvFn = std::mem::transmute(TRAMP.load(Ordering::SeqCst));
    f(a, b, options, handler)
}

unsafe fn install(base: usize, target_off: usize, hookfn: usize) -> usize {
    let target = (base + target_off) as *mut u8;
    for i in 0..COPY_LEN {
        if *target.add(i) != PROLOGUE[i] {
            log(&format!("prologue mismatch at {}: {:#x}", i, *target.add(i)));
            return 0;
        }
    }
    let tramp = VirtualAlloc(ptr::null_mut(), 64, 0x3000, 0x40) as *mut u8;
    for i in 0..COPY_LEN {
        *tramp.add(i) = *target.add(i);
    }
    let back = (base + target_off + COPY_LEN) as u64;
    let mut o = COPY_LEN;
    *tramp.add(o) = 0x48;
    *tramp.add(o + 1) = 0xB8;
    o += 2;
    ptr::write_unaligned(tramp.add(o) as *mut u64, back);
    o += 8;
    *tramp.add(o) = 0xFF;
    *tramp.add(o + 1) = 0xE0;
    TRAMP.store(tramp as usize, Ordering::SeqCst);
    let mut oldp: u32 = 0;
    VirtualProtect(target as *mut c_void, 12, 0x40, &mut oldp);
    *target.add(0) = 0x48;
    *target.add(1) = 0xB8;
    ptr::write_unaligned(target.add(2) as *mut u64, hookfn as u64);
    *target.add(10) = 0xFF;
    *target.add(11) = 0xE0;
    let mut d: u32 = 0;
    VirtualProtect(target as *mut c_void, 12, oldp, &mut d);
    log(&format!("HOOK CreateEnv base={:#x} tramp={:p}", base, tramp));
    tramp as usize
}

fn worker() {
    unsafe {
        for _ in 0..5000 {
            let m = GetModuleHandleW(wide("WebView2Loader.dll").as_ptr());
            if !m.is_null() {
                let p = GetProcAddress(m, b"CreateCoreWebView2EnvironmentWithOptions\0".as_ptr());
                if !p.is_null() {
                    log(&format!("WebView2Loader={:p} CreateEnv={:p}", m, p));
                    install(m as usize, p as usize - m as usize, hook_env as usize);
                    return;
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(2));
        }
        log("worker: gave up waiting WebView2Loader");
    }
}

#[no_mangle]
#[allow(non_snake_case)]
pub extern "system" fn DllMain(_h: *mut c_void, reason: u32, _r: *mut c_void) -> i32 {
    if reason == 1 {
        std::thread::spawn(|| {
            worker();
        });
    }
    1
}
