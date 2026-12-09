# OlkAdblock 项目结构说明

> 源码单一真源：WSL `Ubuntu` 的 `/home/loong/code/olkadblock`；Windows 侧 `D:\Documents\deepseek-harness\系统\OlkAdblock` 存放产物(bin/dist)与文档(docs)。

## 一、为什么 `olkhook` 有单独的 Cargo 配置？

### 1. 它本来就是两个独立的包
| 包 | 位置 | 产物 | crate 类型 |
|---|---|---|---|
| `olkadblock` | `src/` | `OlkAdblock.exe` | bin |
| `olkhook` | `olkhook/src/` | `olk_hook.dll` | cdylib |

两个 `Cargo.toml` 里各有一段空的 `[workspace]`，表示**各自是独立的 workspace**：独立的 `Cargo.lock`、独立的 `target/`，互不共享。`olkhook` 是注入进 Outlook(WebView2) 进程里的独立 DLL，不能依赖主程序，所以物理上就是一个独立 crate。

### 2. 两者的“链接参数”本质不同（这就是不能共用一份 config 的根因）
- **EXE**：需要 `crt2.o`（可执行程序启动用的 C 运行库入口）+ 资源对象 `app.res.o`（清单/图标）。
- **DLL**：需要 `dllcrt2.o`（提供 `DllMainCRTStartup`），**不能**用 `crt2.o`。

### 3. Cargo 会合并父目录的 rustflags（踩过的坑）
Cargo 构建子 crate 时，会把**父目录** `.cargo/config.toml` 里的 `[target.x86_64-pc-windows-gnu].rustflags` 一并合并进来。早先根配置里写了 `crt2.o`，`olkhook` 自身再追加 `dllcrt2.o`，结果一次链接里同时出现 `crt2.o` 和 `dllcrt2.o`：
```
multiple definition of `atexit` / `__mingw_module_is_dll`
undefined reference to `WinMain`
```

### 4. 现在的约定（干净的解法）
- `.cargo/config.toml`（根目录和 `olkhook/` 各一份）**只写 linker**：
  - 宿主目标：`build/cc-host.sh`（`gcc-15` + sysroot 包装）
  - Windows 目标：`rust-lld`
  这样 `cd olkhook && cargo build` 也能独立完成。
- 会互相冲突的 **crt 对象 / 资源** 不写进任何 config，改由 `build/build_m2.sh` 在各自步骤用**环境变量**临时指定：
  ```
  CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS = "-C link-arg=$SC/crt2.o ..."      # 仅 exe 步骤
  CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS = "-C link-arg=$SC/dllcrt2.o"         # 仅 dll 步骤
  ```

**一句话结论**：`olkhook` 的独立 Cargo 配置，是为了让注入 DLL 作为独立 cdylib 包、用专属的 `dllcrt2.o` 链接参数干净构建，避免被主程序 EXE 的 `crt2.o`/资源链接参数污染（否则重复符号、链接失败）。

## 二、目录树

```
olkadblock/
├─ README.md                     项目说明（GitHub 规范放在最外层）
├─ Cargo.toml / Cargo.lock       主程序包(bin)定义与锁定版本
├─ .cargo/config.toml            链接器配置（仅 linker）
├─ app.rc                        资源脚本：清单(24) + 图标(1)
├─ olkadblock.exe.manifest       requireAdministrator + DPI + 兼容性
├─ app.ico                       程序图标
├─ hide_script.js                隐藏脚本源码（被 include_str! 内嵌进 exe）
├─ build/
│  ├─ build_m2.sh                一键交叉编译（WSL → Windows PE）
│  ├─ cc-host.sh                 宿主 C 编译器包装（gcc-15 + sysroot）
│  ├─ config.host.toml           参考：宿主目标链接配置
│  ├─ config.win.toml            参考：Windows 目标链接配置
│  └─ BUILD.md                   构建说明
├─ src/                          主程序源码（10 个模块，见三）
├─ olkhook/                      独立注入 DLL 包
│  ├─ Cargo.toml                 [workspace] + [lib] cdylib
│  ├─ Cargo.lock
│  ├─ .cargo/config.toml         独立 linker（仅 linker，无 rustflags）
│  └─ src/lib.rs                 hook CreateCoreWebView2EnvironmentWithOptions
├─ tools/                        43 个一次性 CDP 调试脚本（开发用，不参与构建）
├─ docs/                         设计文档、验证截图、本结构说明
└─ dist/                         构建产物：OlkAdblock.exe / olk_hook.dll / hide_script.js
```

## 三、主程序模块职责（src/，约 2000 行）

| 模块 | 行数 | 职责 |
|---|---|---|
| `main.rs` | 319 | 入口；单实例互斥；提权兜底 `relaunch_elevated`；CLI(`--diagnose/--etw-test/--open-outlook/--autostart`)；启动 core 线程；系统托盘菜单（状态/打开Outlook/暂停守护/打开配置文件/打开数据目录/开机自启/退出）；图标 |
| `core.rs` | 320 | 核心状态机 Idle/Injecting/Running/Restarting；ETW 唤醒；枚举并注入 olk；晚启动检测与重启；CDP attach + 执行隐藏脚本；网络拦截触发；prearm 预埋；`request_restart`/`toggle_paused` |
| `etw.rs` | 176 | `is_elevated`；NT Kernel Logger 进程事件实时会话（StartTraceW/OpenTraceW/ProcessTrace）；`try_start`/`stop`，用于“进程一创建就唤醒” |
| `olkinject.rs` | 201 | 找到所有 `olk.exe`；判断是否已加载 `olk_hook.dll`；远程注入 DLL；`has_child` |
| `procs.rs` | 102 | 进程快照（Toolhelp / NtQuery）；`parents_with_webview`（判断某 olk 是否已有 WebView2 子进程） |
| `cdp.rs` | 227 | HTTP `/json/version`、`/json/list`；WebSocket CDP(tungstenite)；attach / evaluate / addScriptToEvaluateOnNewDocument；`port_up`；广告域名 Fetch 拦截 |
| `hide.rs` | 12 | 取隐藏脚本：优先 `data_dir/hide_script.js`（热改），否则用 `include_str!` 内嵌 |
| `config.rs` | 101 | `Config` 结构与默认值；`load_or_create`/`save` |
| `log.rs` | 32 | `data_dir`/`log_dir`；写日志 |
| `winutil.rs` | 102 | `kill_olk`、`start_outlook`(shell:AppsFolder)、开机自启(注册表 HKCU Run)、`open_path` |
| `icon_rgba.rs` | 261 | 32×32 RGBA 图标数组（托盘/窗口图标） |

注入器 `olkhook/src/lib.rs`（147 行）：注入目标进程后 hook `CreateCoreWebView2EnvironmentWithOptions`，把 `--remote-debugging-port=<port>` 等参数追加进 WebView2 环境选项，使 Outlook 的 WebView2 开放 CDP 端口，供主程序 attach 后注入隐藏脚本 / 网络拦截。

## 四、构建流程（`build/build_m2.sh`）

1. 用 WSL 的 `rustc stable`（宿主 linux-gnu）交叉编译到 `x86_64-pc-windows-gnu`。
2. `windres app.rc → app.res.o`（嵌入清单 + 图标）。
3. 构建期 build-script 需要 C 链接器 → 通过 `cc-host.sh`（sysroot 里的 gcc-15）完成。
4. 主程序 EXE：`rust-lld` + `crt2.o` + `app.res.o`。
5. `olkhook` DLL：`rust-lld` + `dllcrt2.o`。
6. 产物复制到 `dist/`，并同步 Windows 侧 `bin/`。

## 五、产物与运行时数据

- 产物（`dist/`、Windows `bin/`）：`OlkAdblock.exe`、`olk_hook.dll`、`hide_script.js`。
- 安装包（`dist/` 与 `Downloads/`）：`OlkAdblock-Setup-0.1.1.exe`。
- 运行时数据目录：`%LOCALAPPDATA%\OlkAdblock`，含 `config.json`、`hide_script.js`（可热改）、`logs/`。
- 安装目录：`%LOCALAPPDATA%\Programs\OlkAdblock`。
