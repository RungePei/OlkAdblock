# OlkAdblock

[![Build](https://github.com/RungePei/OlkAdblock/actions/workflows/build.yml/badge.svg)](https://github.com/RungePei/OlkAdblock/actions/workflows/build.yml)

新版 Outlook（Windows 上的 `olk.exe` / WebView2 外壳）广告与推广元素清理工具。**单进程 Rust 程序**，常驻系统托盘，自动发现 Outlook 进程、注入调试端口、在页面内隐藏广告与推广按钮，并在网络层直接拦截广告域名请求。

> 只作用于 Outlook 自己的 WebView2 页面与网络请求，不修改 Outlook 程序本体；邮件数据仍走 `outlook.office.com`，收发邮件不受影响。

---

## ✨ 功能特性

| 功能 | 说明 |
|---|---|
| 广告 / 推广行隐藏 | 隐藏邮件列表里带「广告 / 廣告」标签的行（`Ogt7j` 容器） |
| 顶部广告位 & 加载骨架 | 隐藏列表顶部空广告占位块及其 Shimmer 加载动画 |
| 推广按钮隐藏 | 隐藏顶部「购买 Microsoft 365」按钮、Copilot 按钮、新 Outlook 切换开关 |
| 网络层广告拦截 | 通过 CDP `Fetch` 域在请求发出前拦截广告域名（`arc.msn.com`、`adnxs.com`、`3lift.com`、`taboola.com` 等），**广告请求根本不发** |
| 实时抗刷新 | 用 `MutationObserver` + 持久化注入脚本，页面切换 / 刷新 / 重开仍生效 |
| ETW 实时唤醒 | 监听 Windows 进程创建事件（`NT Kernel Logger`），Outlook 一启动立刻注入，**无轮询回退**（需管理员） |
| 自动补注入 | 晚启动 / 多进程切换时，检测到 `olk.exe` 没有调试端口会自动快速重启一次以抢注入窗口 |
| 系统托盘 | 状态、启动/重启 Outlook、暂停守护、打开配置文件、打开数据目录、开机自启、退出 |
| 热更新隐藏脚本 | 数据目录下的 `hide_script.js` 会覆盖内嵌版本，改完无需重编译 |
| 开机自启（可选） | 默认关闭；托盘勾选项，写入 `HKCU\...\Run` |
| 启动时自动打开 Outlook | 托盘开关；开启后启动/恢复拦截时自动启动（已在运行则重启）Outlook，无确认弹窗 |

---

## 🧩 简单原理

新版 Outlook 的界面由 **WebView2**（Chromium 内核）渲染，而 WebView2 只在**启动瞬间创建一次**，默认不开放调试端口。OlkAdblock 的做法是"在它启动的那一刻把调试接口打开，再从调试接口里清理页面"：

1. **发现进程**：以管理员权限运行，用 ETW 监听进程创建事件；一出现 `olk.exe` 立即行动。
2. **注入钩子**：把 `olk_hook.dll` 注入 `olk.exe`，钩住 `CreateCoreWebView2EnvironmentWithOptions`，强制给 WebView2 加上 `--remote-debugging-port=9223`（仅监听 127.0.0.1）。
3. **连接调试接口**：主程序通过 CDP（WebSocket）连上页面。
4. **清理页面**：用 `Page.addScriptToEvaluateOnNewDocument` 注入隐藏脚本——按「广告/廣告」标签、容器 class、元素尺寸与位置识别目标，统一 `display:none`，并用 `MutationObserver` 持续生效。
5. **拦截网络**：同时用 `Fetch` 域把广告域名直接挡在请求发出之前，所以顶部的加载骨架动画和空广告位都不会出现。

> 双保险：网络拦截让广告"请求不到"，页面脚本让残留的广告/按钮"看不见"。

---

## 🚀 使用

- 双击 `OlkAdblock.exe` 启动（**会弹 UAC，需点「是」**，因为 ETW 需要管理员权限），右下角托盘出现图标。
- 启动后默认只驻留托盘。若希望自动打理 Outlook，勾选托盘菜单里的**「启动时自动打开 Outlook」**：之后每次启动程序或从「暂停守护」恢复时，会自动打开 Outlook（若已在运行则重启一次以接管广告过滤），无需逐次确认。不想自动时可随时取消勾选；托盘「启动/重启 Outlook」仍可手动触发。
- 托盘菜单：
  - 状态：运行中（不可点）
  - 启动/重启 Outlook
  - 暂停守护 / 恢复守护
  - 打开配置文件 / 打开数据目录
  - 开机自启：开 / 关
  - 退出
- 启动/重启 Outlook 后程序会自动注入并清理广告，无需其它操作。
- **开机自启默认关闭**；如需自启，在托盘切换「开机自启：开」。由于程序要求管理员权限，登录自启会弹一次 UAC；若想静默自启可改用「计划任务·最高权限」。

---

## ⚙️ 配置 `config.json`

首次运行自动生成于 `%LOCALAPPDATA%\OlkAdblock\config.json`；托盘「打开配置文件」可直接编辑。

| 字段 | 默认 | 说明 |
|---|---|---|
| `debugPort` | `9223` | CDP 端口（仅 127.0.0.1） |
| `idlePollMs` | `100` | 无 Outlook 时 ETW 等待超时上限（有事件会立即唤醒，非轮询） |
| `healthPollMs` | `5000` | 已连接后的保活间隔 |
| `injectTimeoutMs` | `45000` | 等待 WebView2 环境的超时 |
| `extraBrowserArgs` | `""` | 追加给 WebView2 的命令行参数 |
| `useEtw` | `true` | 保留字段（本版本固定 ETW，需管理员） |
| `autoRestartLateStart` | `true` | 晚启动时是否自动重启 olk 抢注入窗口 |
| `autoOpenOutlook` | `false` | 拦截启用（启动或从暂停恢复）时，是否自动打开/重启 Outlook（与托盘开关联动） |
| `autostart` / `paused` | `false` | 自启 / 暂停状态 |
| `hideTexts` | `["广告","廣告"]` | 识别广告行的标签文本 |
| `blockAds` | `true` | 是否启用网络层广告域名拦截 |
| `adBlockDomains` | 见默认 | 要拦截的广告域名片段（子串匹配，支持 `*`），默认含 `arc.msn.com`、`adnxs.com`、`3lift.com`、`taboola.com`、`doubleclick.net` 等 |

---

## ⚠️ 注意事项

- **权限**：注入 + 隐藏本身不需要管理员；但 **ETW 事件驱动需要管理员**（exe 清单已声明 `requireAdministrator`，双击即弹 UAC）。
- **打开方式**：直接双击 Outlook 时若程序启动较晚，会自动快速重启一次抢注入；用托盘「启动/重启 Outlook」更顺（先预注入、无需重启）。
- **只拦广告域名**，不碰 `outlook.office.com`；如误拦正常内容，把对应域名从 `adBlockDomains` 删掉，或将 `blockAds` 设为 `false` 只用 DOM 隐藏。
- Outlook / WebView2 大版本更新后若注入点变化可能失效，需重新适配并重新编译 `olk_hook.dll`。
- **卸载**：托盘「退出」→ 托盘关闭「开机自启」→ 删除程序目录，并删除 `%LOCALAPPDATA%\OlkAdblock`。

---

## 🔨 自行编译

### 环境

- **WSL2 Ubuntu**（本项目在 WSL 下交叉编译为 Windows 程序，无需 root）
- **Rust stable** + 目标与组件：
  ```bash
  rustup target add x86_64-pc-windows-gnu
  rustup component add rust-mingw
  ```
- **host 构建脚本需要的 C 链接器**：本工程用 `~/sysroot` 里的 `gcc-15`（由 apt 的 deb 提取，见 `build/cc-host.sh`）
- **`x86_64-w64-mingw32-dlltool`**（`windows` crate 的 raw-dylib 需要，位于 `~/sysroot/usr/bin/`）
- 运行时库 `libc.so.6`、`libm.so.6`、`ld-linux-x86-64.so.2` 等按绝对路径放入 `~/sysroot`

> 更细的环境搭建与踩坑记录见 `build/BUILD.md`。

### 编译

```bash
cd /home/loong/code/olkadblock
bash build/build_m2.sh
```

产物输出到 `dist/`：

- `OlkAdblock.exe` —— 主程序（GUI 子系统，双击无黑窗）
- `olk_hook.dll` —— 注入钩子 DLL（**必须与 exe 同目录，文件名不能改**）
- `hide_script.js` —— 页面隐藏脚本

### 关键链接参数（供自行构建参考）

`olkadblock`（EXE）与 `olkhook`（DLL）是两个独立包，链接参数不同：

- EXE：`rust-lld` + `crt2.o` + `app.res.o`（清单/图标资源）
- DLL：`rust-lld` + `dllcrt2.o`（提供 `DllMainCRTStartup`）

`.cargo/config.toml` **只放 linker、不放 rustflags**（否则父目录参数会污染子 crate）；`crt2.o` / `dllcrt2.o` 由 `build/build_m2.sh` 在各自步骤用环境变量 `CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS` 临时指定。
