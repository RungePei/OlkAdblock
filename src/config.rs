use serde::{Deserialize, Serialize};

use crate::log::data_dir;

#[derive(Clone, Serialize, Deserialize)]
pub struct Config {
    #[serde(rename = "debugPort")]
    pub debug_port: u16,
    #[serde(rename = "idlePollMs")]
    pub idle_poll_ms: u64,
    #[serde(rename = "healthPollMs")]
    pub health_poll_ms: u64,
    #[serde(rename = "injectTimeoutMs")]
    pub inject_timeout_ms: u64,
    #[serde(rename = "extraBrowserArgs")]
    pub extra_browser_args: String,
    #[serde(rename = "autoRestartLateStart")]
    pub auto_restart_late_start: bool,
    #[serde(rename = "useEtw")]
    pub use_etw: bool,
    pub autostart: bool,
    pub paused: bool,
    /// 启动/恢复拦截时，是否提示用户启动或重启 Outlook。
    #[serde(rename = "promptStartOutlook", default = "default_true")]
    pub prompt_start_outlook: bool,
    #[serde(rename = "logLevel")]
    pub log_level: String,
    #[serde(rename = "hideTexts")]
    pub hide_texts: Vec<String>,
    /// 网络层直接拦截广告域名（连请求都不发）。
    #[serde(rename = "blockAds", default = "default_true")]
    pub block_ads: bool,
    /// 广告域名片段（子串匹配，支持 * 通配）。
    #[serde(rename = "adBlockDomains", default = "default_ad_domains")]
    pub ad_block_domains: Vec<String>,
}

fn default_true() -> bool {
    true
}

fn default_ad_domains() -> Vec<String> {
    [
        "arc.msn.com",
        "adnxs.com",
        "adnxs-simple.com",
        "3lift.com",
        "taboola.com",
        "archive-digger.com",
        "doubleclick.net",
        "amazon-adsystem.com",
        "criteo.com",
        "criteo.net",
        "smartadserver.com",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect()
}

impl Default for Config {
    fn default() -> Self {
        Config {
            debug_port: 9223,
            idle_poll_ms: 100,
            health_poll_ms: 5000,
            inject_timeout_ms: 45000,
            extra_browser_args: "--no-sandbox --disable-features=msEdgeCorporateEdgeMode".to_string(),
            auto_restart_late_start: true,
            use_etw: true,
            autostart: false,
            paused: false,
            prompt_start_outlook: true,
            log_level: "info".to_string(),
            hide_texts: vec!["广告".to_string(), "廣告".to_string()],
            block_ads: true,
            ad_block_domains: default_ad_domains(),
        }
    }
}

pub fn load_or_create() -> Config {
    let dir = data_dir();
    let _ = std::fs::create_dir_all(&dir);
    let p = dir.join("config.json");
    if let Ok(s) = std::fs::read_to_string(&p) {
        if let Ok(c) = serde_json::from_str::<Config>(&s) {
            return c;
        }
    }
    let c = Config::default();
    if let Ok(s) = serde_json::to_string_pretty(&c) {
        let _ = std::fs::write(&p, s);
    }
    c
}

pub fn save(c: &Config) {
    let dir = data_dir();
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(s) = serde_json::to_string_pretty(c) {
        let _ = std::fs::write(dir.join("config.json"), s);
    }
}

