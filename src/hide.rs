use std::ffi::c_void;

pub const HIDE_SCRIPT: &str = include_str!("../hide_script.js");

/// 允许安装目录下的 hide_script.js 覆盖内嵌脚本，便于热改。
pub fn script() -> String {
    let p = crate::log::data_dir().join("hide_script.js");
    std::fs::read_to_string(&p).unwrap_or_else(|_| HIDE_SCRIPT.to_string())
}

#[allow(dead_code)]
pub fn _unused(_: *mut c_void) {}
