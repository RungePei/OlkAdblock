# OlkAdblock（Rust 单进程版）设计文档

> 目标：把现在"Rust 注入器(fastinject) + Node 守护(supervisor) + PowerShell 启动器"三段式结构，收拢成**一个常驻的 Rust 进程**，带托盘、ETW 事件驱动、免重启注入、零 Node 依赖。
> 状态：**定稿 v1.1（已按 2026-12-07 决策更新）**。

---

## 0. 已确定的关键决策（v1.1）

| 项 | 决策 |
|---|---|
| 第二个 olk 进程 | **不追踪**。只守护主实例，出现额外 olk 进程不处理 |
| 空闲检测 | **直接上 ETW**（`Microsoft-Windows-Kernel-Process` 进程创建事件）；轮询仅作兜底 |
| 晚启动（启动时 Outlook 已开且未注入） | **自动重启 olk**（不询问） |
| 命名 | 产品/主程序 = **OlkAdblock.exe**；内部注入模块 = `olkinject` |
| 开机自启 | **默认不开启**；由用户在托盘里自行配置 |

---

## 1. 背景与目标

### 1.1 现状（v2，已上线可用）
- `fastinject.exe`（Rust）：只在"我们主动启动 Outlook"前临时运行 ≤25s，2ms 轮询并注入 `olk_hook.dll`。
- `olk_supervisor.js`（Node v26.12.1）：每 2.5s 轮询 CDP / 进程状态，负责 attach + 注入隐藏脚本、自愈重拉。
- `launch_outlook_injected.ps1`（PowerShell）：先起 fastinject，睡 150ms，再 `shell:AppsFolder` 激活 Outlook（"先埋后启"）。
- 计划任务 `OlkAdblock-Autostart`：登录触发 + 每 5 分钟巡检。
- 结果：登录自启实例无广告；但**用户手动打开 Outlook** 时 supervisor 要 2.5s 才发现 → 早已错过 161ms 窗口 → 只能"杀掉重开"，有 ~25s 黑屏。

### 1.2 v3 目标
1. **单进程**：一个 `OlkAdblock.exe` 同时负责 注入 + CDP 守护 + 托盘。去掉 Node、去掉 PowerShell 启动器的脆弱时序。
2. **免重启**：常驻进程在你双击 Outlook 的瞬间就在等 → 毫秒内注入，不再"杀重开"。
3. **ETW 事件驱动**：空闲零轮询开销；收到 olk 进程创建事件后立即注入。
4. **托盘管理**：状态可视、可暂停/恢复、可立即重启 Outlook、可开关开机自启（默认关）、可退出。
5. **安全可逆**：只在本进程内存里注入、只开 127.0.0.1 的调试端口、不改系统、不装证书、不劫持网络；关掉即复原。

### 1.3 非目标
- 不做内核驱动、不破解签名、不改 Outlook 安装文件/服务器数据。
- 不只做"网页版 Outlook"，只针对 `olk.exe` 原生窗口。
- 不追踪/不管第二个 olk 进程。

---

## 2. 关键约束与原理（锚定数字）

| 事实 | 来源/实测 |
|---|---|
| Outlook 界面 = WebView2（Chromium）加载 `outlook.office.com` | 进程树 olk.exe → msedgewebview2 |
| `olk.exe` 出现 → WebView2 创建 = **约 161ms 窗口** | 实测 t≈486ms vs t≈647ms |
| `olk.exe`（宿主）可注入：ACG=0x4 / BinarySignature=0x0 | GetProcessMitigationPolicy |
| renderer 锁死：ACG 禁动态代码 + 仅微软签名 → 未签名 DLL 载入失败 | 注入返回 HMODULE=0 |
| 端口只能在 WebView2 **创建时**给；运行中无法补 | 官方行为 |
| Outlook 显式传 `AdditionalBrowserArguments`，**覆盖**环境变量/策略 | v2 实测 |
| 钩点：`WebView2Loader.dll!CreateCoreWebView2EnvironmentWithOptions`（跨 DLL，不被内联） | v2 实测可行 |
| COM：`ICoreWebView2EnvironmentOptions` vtable[3]=get_AdditionalBrowserArguments，vtable[4]=put_ | ABI 实测 |
| 隐藏脚本按 **CDP 会话**生效（`addScriptToEvaluateOnNewDocument`），WS 断则刷新后失效 | v2 实测 |

**注入成功三条件（本设计的判定基石）：**
1. `olk_hook.dll` 已加载进 `olk.exe`（模块列表可见）；
2. `http://127.0.0.1:9223/json/version` 返回 200；
3. 至少一个匹配的 page target 已 attach，且隐藏脚本已成功注册 + 执行一次。

---

## 3. 总体架构

```
                     ┌───────────────────────────────────────────┐
                     │            OlkAdblock.exe（单进程）          │
                     │                                           │
  Win32 消息循环 ────►│  tray 线程 (tray-icon + muda 菜单)          │
  (main thread)      │      │ 命令(channel)                        │
                     │      ▼                                    │
                     │  core 状态机线程（ETW 消费 + 定时器 + 决策） │
                     │      │                                    │
                     │      ├─► olkinject 模块 (Toolhelp/注入)     │
                     │      ├─► etw 模块 (进程创建事件订阅)         │
                     │      └─► cdp 模块 (tungstenite WS 客户端)   │
                     │              │                            │
                     │  config / log / winutil(单实例/任务/启停)    │
                     └──────────────┼────────────────────────────┘
                                    │ 注入 olk_hook.dll
                                    ▼
                    olk.exe (WebView2Loader → CreateWebView2Environment)
                                    │ --remote-debugging-port=9223
                                    ▼
                          WebView2 内核 (CDP :9223)
                                    │ Page.addScriptToEvaluateOnNewDocument(HIDE)
                                    ▼
                          页面 DOM：隐藏「广告」列表行
```

- **单实例**：启动时 `CreateMutexW` 命名互斥量；已存在则唤起已有实例的托盘并退出。
- **两线程模型**：
  - **main**：Win32 消息循环（托盘/菜单事件）。`tray-icon` 需要事件循环。
  - **core 线程**：ETW 事件消费 + 状态机 + CDP 守护。
  - 线程间用 `crossbeam-channel` 传命令/事件；共享状态用 `AtomicU8` + `Mutex`。
- **无 async 运行时**：`tungstenite` 同步阻塞 + 独立线程/超时；ETW 用独立线程回调。

---

## 4. 状态机（核心）

### 4.1 状态定义
| 状态 | 含义 | 驱动 |
|---|---|---|
| `IdleWaiting` | Outlook 未运行，等待其出现 | **ETW 进程创建事件**（0 开销）；兜底 ```idlePollMs``` 轮询 |
| `Injecting` | 已发现 olk，正在注入 + 等端口 | 注入重试 100ms，超时 5s |
| `Running` | 已注入且 CDP 通、隐藏脚本已挂 | **1000ms** 健康巡检 |
| `Restarting` | 自动重启 Outlook（晚启动/兜底） | 事件驱动 |
| `Paused` | 用户托盘暂停 | 不巡检（仅托盘） |
| `Error` | 多次失败 | 退避重试（上限 60s） |

### 4.2 迁移

```
   ETW: olk.exe 创建事件
        │
        ▼
 ┌──────────────┐   注入成功(三条件)   ┌────────────┐
 │  IdleWaiting │ ───────────────────► │  Running   │
 │ (ETW, 0开销) │                      │  (1000ms)  │
 └──────────────┘                      └─────┬──────┘
        ▲   olk 消失(用户关闭)                 │ CDP 掉线 & olk 在
        │                                     ▼
        │                              ┌────────────┐
        │                              │ 重连 attach │ 失败≥3次→ Restarting
        │                              └────────────┘
        │
   ┌────┴───────┐  启动时发现已经开着且未注入
   │ Restarting │◄──────────────────────────────
   │ (自动重启)  │
   └────────────┘
```

### 4.3 关键规则
- **空闲不轮询**：`IdleWaiting` 靠 ETW 事件唤醒；只在 ETW 不可用时用兜底轮询。
- **不追踪第二个 olk 进程**：只守护主实例；不做 pid 集合比对。
- **"晚启动"处理（已定：直接重启）**：进程刚起来时若发现 Outlook **已在运行且未注入**（>161ms，来不及）→ **自动 `Restarting`**：结束 olk 并重启成注入态，无需询问。
- **WebView2 崩溃/重载**：`Running` 下 `/json/version` 失败但 olk 仍在 → 重连 WS / 重新 attach；连续 3 次失败 → `Restarting` 兜底。
- **用户关闭 Outlook**：回到 `IdleWaiting`，**不重启**（尊重用户意图）。
- **暂停**：托盘暂停 → `Paused`。恢复再按当前状态回到 `IdleWaiting`/`Running`。

---

## 5. 模块设计

### 5.1 core（状态机）
- 持有：`config`、当前 `State`、CDP 客户端句柄、ETW 订阅句柄、托盘命令接收端。
- 事件来源：ETW 事件、CDP 健康结果、托盘命令；汇总后驱动状态迁移。
- 对外命令：`Pause/Resume/RestartOutlook/OpenOutlook/ToggleAutostart/Quit/RefreshStatus`。

### 5.2 olkinject（原 fastinject 的取代）
- 职责：发现 olk 进程、注入 `olk_hook.dll`、校验模块已加载。
- 复用现有 Win32 原语（已验证）：
  - `CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS)` 枚举 → 找 `olk.exe`；
  - `OpenProcess(PROCESS_ALL_ACCESS)` → `VirtualAllocEx` → `WriteProcessMemory`(UTF-16 DLL 全路径) → `CreateRemoteThread(LoadLibraryW)` → `WaitForSingleObject` + `GetExitCodeThread`；
  - 校验：再枚举该进程模块，确认 `olk_hook.dll` 在列。
- 注入目标仅 olk.exe 主进程（ACG=0x4 允许）。

### 5.3 etw（进程创建事件）
- 订阅 `Microsoft-Windows-Kernel-Process` provider 的 `ProcessStart`（EventID 1）；
- 过滤 `ImageName == olk.exe` → 向 core 发 `OlkStarted{pid}` 事件；
- 实现：`ferrisetw`/`etw` crate 的实时会话（real-time session），独立线程回调；
- 失败或不可用 → 回退到 `idlePollMs` 轮询（记 warn）。

### 5.4 olkhook.dll（被注入的 DLL，保留现成实现）
- worker 线程：轮询 `GetModuleHandleW("WebView2Loader.dll")` → `GetProcAddress("CreateCoreWebView2EnvironmentWithOptions")`；
- inline detour（`VirtualProtect` RWX + trampoline 复制序言 16 字节 + `mov rax,imm64;jmp rax`）；
- hook 体：取 `options` 的 vtable[3] 读原 `AdditionalBrowserArguments`，追加
  ` --remote-debugging-port=9223 --no-sandbox --disable-features=msEdgeCorporateEdgeMode`，vtable[4] 写回，再调原函数；
- 日志到 `logs\hook.log`。
- 保留 v2 已验证的序言字节校验；找不到/序言不符 → 记 `hook_miss`，由 core 决定降级（提示更新）。

### 5.5 cdp（CDP 守护）
- `tungstenite` 同步 WS 客户端：`GET http://127.0.0.1:9223/json/list` 选 `type==page && url` 匹配 `/outlook\.office\.com\/(mail|calendar|people)/i` 的 target，连 `webSocketDebuggerUrl`。
- 会话内调用序：`Page.enable` → `Runtime.enable` → `Page.addScriptToEvaluateOnNewDocument{source:HIDE}` → `Runtime.evaluate{HIDE}`。
- **保持常驻 + 断线重连**（onclose/onerror → 重连，退避 0.5~5s）。
- 每条消息 4s 超时；每次 evaluate 返回校验 `{hiddenCount,...}` 记日志。
- 健康检查：`GET /json/version` 200 视为端口活。

### 5.6 hide（隐藏脚本，复用）
- 规则：
  - 遍历 `div,span`，取 `textContent.trim()` **恰好等于**「广告」或「廣告」且 `children.length===0` 的叶子；
  - 向上最多 12 层，在 `offsetHeight<=160` 内取最后一个 `offsetHeight>=40` 的祖先为"行"；
  - 设 `data-olkhid="1"` + `display:none`；
  - 注入 `<style>[data-olkhid]{display:none!important}</style>`；
  - `MutationObserver(childList,subtree)` + `setInterval(1200)` 兜底重扫；`window.__olkAbV4` 幂等。
  - document-start 安全：`documentElement` 未就绪时 30ms 轮询再 init（v2 已修）。
- 脚本以**内嵌字符串**编进 exe（允许同目录 `hide_script.js` 覆盖，便于热改）。

### 5.7 tray（托盘）
- `tray-icon` 0.28 + `muda` 菜单。图标随状态变色：灰(Idle) / 绿(Running) / 黄(Injecting) / 红(Error) / 暂停。
- 菜单项：
  - `状态：<文字>`（不可点："等待 Outlook / 已守护(9223) / 注入中 / 已暂停 / 错误:xx"）；
  - `打开 Outlook`
  - `立即重启 Outlook 以生效`
  - `暂停守护 / 恢复守护`
  - `开机自启`（勾选，**默认不勾**；切换计划任务 Enable/Disable）
  - `查看日志`
  - `关于`（版本、端口、WebView2 版本）
  - `退出`
- 双击托盘 = 打开 Outlook。
- tooltip：`OlkAdblock · 已守护 :9223`。

### 5.8 config（持久化）
- 路径 `%LOCALAPPDATA%\OlkAdblock\config.json`：

```json
{
  "debugPort": 9223,
  "idlePollMs": 100,
  "healthPollMs": 1000,
  "injectTimeoutMs": 5000,
  "extraBrowserArgs": "--no-sandbox --disable-features=msEdgeCorporateEdgeMode",
  "autoRestartLateStart": true,
  "useEtw": true,
  "autostart": false,
  "paused": false,
  "logLevel": "info",
  "hideTexts": ["广告", "廣告"]
}
```

### 5.9 winutil
- 单实例：`CreateMutexW(L"Global\\OlkAdblock_Singleton")`。
- 启动 Outlook：`ShellExecuteW` / `Start-Process "shell:AppsFolder\Microsoft.OutlookForWindows_8wekyb3d8bbwe!Microsoft.OutlookforWindows"`。
- 结束 Outlook：`taskkill /IM olk.exe /F`（仅 Restarting 用）。
- 计划任务：`ITaskService` COM 或 `schtasks`；提供 注册/删除/查询/启用/禁用。
- 读取 `GetProcessMitigationPolicy`（诊断用）。

### 5.10 log
- `%LOCALAPPDATA%\OlkAdblock\logs\main.log`，按大小轮转（5MB×3）。
- `--diagnose` 子命令打印：当前状态、CDP version、已注入模块、页面 target 列表、`hiddenCount`。

---

## 6. 线程与并发模型

| 线程 | 职责 | 关键点 |
|---|---|---|
| main | `tray-icon` 事件循环 + 菜单回调 | 回调只向 core 发命令，不阻塞 |
| core | 状态机、ETW 汇总、注入决策、CDP 健康检查 | 事件 + 条件变量驱动，按状态取超时 |
| etw | 实时会话消费进程事件 | 独立线程回调，过滤 olk.exe |
| cdp | 维持 WS、收报文、evaluate | 阻塞式 tungstenite；超时 4s；断线重连 |

- 命令通道：main→core `mpsc::Sender<Command>`；core→tray 更新状态用 `Arc<Mutex<Status>>` + 刷新 tooltip/菜单。
- 不使用 tokio。

---

## 7. 检测策略：ETW 为主，轮询兜底（已定）

- **主方案 ETW**：订阅 `Microsoft-Windows-Kernel-Process` 的进程创建事件（EventID 1，ImageName=olk.exe）。空闲 **0 开销**，事件到达后立即 `Injecting`。
  - 说明：用户态**没有**官方进程创建回调（`PsSetCreateProcessNotifyRoutine` 需内核驱动），低延迟只有 **ETW 或轮询**；WMI 太慢（100ms~1s）禁用。
  - 实现注意：ETW 实时会话需要相应权限；`ferrisetw`/`etw` crate；若创建会话失败 → 回退轮询并记 warn。
- **兜底轮询**：`idlePollMs=100`（可配 25~100）。预算：检测 ≤100ms + 注入 ~10–20ms ≈ 110–120ms < 161ms（边沿），故只在 ETW 不可用时启用，并把默认降到 25ms 更稳。

---

## 8. 边界与异常处理

| 场景 | 处理 |
|---|---|
| 启动时 Outlook 已开（未注入） | **自动 `Restarting`**（结束 olk + 重启成注入态），不询问 |
| WebView2 崩溃 / CDP 掉线 | 重连 attach；连续 3 次失败 → 重启 olk |
| Outlook/WebView2 自动升级 | hook 目标为导出名（RVA 不依赖）；若序言不符 → `hook_miss` → 托盘提示"可能需更新 DLL"，可一键重启重试 |
| 注入被拒（权限/杀软拦截） | 重试 3 次，仍失败 → `Error`（红图标）+ 日志 |
| 用户关闭 Outlook | 回 `IdleWaiting`，不重启 |
| 系统休眠/唤醒 | 唤醒后 ETW 会话若断则重建；立即做一次状态核对 |
| 多账户 | 无影响（只隐藏 DOM 行） |
| 多 olk 进程 | **不处理**（按需求） |
| 重复启动 | 单实例互斥，唤起已有托盘 |

---

## 9. 部署与自启

- 目录 `C:\Users\Loong\AppData\Local\OlkAdblock\`：
  ```
  OlkAdblock.exe          # 单进程主程序（内嵌 hide 脚本；可选外部 hide_script.js 覆盖）
  olk_hook.dll            # 被注入 DLL
  config.json             # 配置
  logs\                   # 日志
  ```
- **自启（默认关闭）**：提供计划任务 `OlkAdblock-Autostart`（模板，默认 `Disabled`）
  - 触发器：`AtLogOn`(XPS\Loong)；动作：`OlkAdblock.exe --autostart`；
  - Principal：Interactive，`StartWhenAvailable`，`ExecutionTimeLimit=0`，`MultipleInstances=IgnoreNew`。
  - **用户从托盘"开机自启"勾选后才启用该任务**。
- **看门狗（仅当自启开启时）**：每 5 分钟检查 `OlkAdblock.exe` 是否在跑，不在则启动（幂等）。
- **卸载**：托盘"退出" → 删除任务 → 删目录。退出后 Outlook 下次启动即恢复原样（DLL 只在内存）。

---

## 10. 工程结构与依赖

```
olkadblock/
├─ Cargo.toml
├─ build.rs                # 嵌入图标/资源
├─ src/
│  ├─ main.rs              # 入口、单实例、子命令(--autostart/--diagnose)
│  ├─ core.rs              # 状态机
│  ├─ olkinject.rs         # 进程发现 + DLL 注入 + 校验
│  ├─ etw.rs               # ETW 进程创建订阅
│  ├─ cdp.rs               # WS 客户端 + CDP
│  ├─ hide.rs              # 隐藏脚本(内嵌 JS)
│  ├─ tray.rs              # tray-icon 菜单
│  ├─ config.rs
│  ├─ winutil.rs
│  └─ log.rs
├─ olkhook/                # 单独 crate: cdylib 被注入 DLL（复用现实现）
│  ├─ Cargo.toml
│  └─ src/lib.rs
└─ hide_script.js          # 源（构建时 include_str!）
```

依赖（版本已核实可用）：
- `windows = "0.101"`（Win32：Toolhelp/内存/进程/托盘/COM）
- `tray-icon = "0.28"` + `muda`（菜单）
- `tungstenite = "0.30"`（WS，同步）
- `serde` / `serde_json`
- `crossbeam-channel`
- `ferrisetw` / `etw`（ETW）
- 构建：`x86_64-pc-windows-gnu`（沿用现 WSL 交叉编译配置：rust-lld + self-contained + dllcrt2.o）

> `olkhook` 保持独立 crate（`crate-type=["cdylib"]`）。

---

## 11. 与现有实现的映射

| 现有 | 处理 |
|---|---|
| `fastinject.exe` | 逻辑并入 `olkinject.rs`（不再独立 exe） |
| `olk_hook.dll` | 保留，迁入 `olkhook` crate |
| `olk_supervisor.js` | 用 `core.rs`+`cdp.rs` 重写；Node 版保留作回退 |
| `hide_script.js` | 保留逻辑，内嵌进 exe |
| `launch_outlook_injected.ps1` | **删除** |
| `launch_olk_adblock.ps1` / `olk_adblock_daemon.js` / `olk_arg.dll` / `inject-core.ps1` | 删除（旧版残留） |
| 计划任务 `OlkAdblock-Autostart` | 改为模板（默认 Disabled），动作指向 `OlkAdblock.exe --autostart` |
| README.md | 重写为新架构 |

---

## 12. 测试矩阵

| # | 用例 | 期望 |
|---|---|---|
| 1 | 冷启动（后台启动程序 + 手动开 Outlook） | 广告隐藏 |
| 2 | 用户手动打开 Outlook | **不杀不重开**，直接注入，广告隐藏（核心目标） |
| 3 | 页面刷新 / 重载 | 广告仍隐藏（抗刷新） |
| 4 | 切换 收件箱/其他 标签 | 广告行不出现 |
| 5 | Outlook 关闭再开 | ETW 收到事件→注入 |
| 6 | CDP 掉线 | 重连/兜底重启 |
| 7 | 休眠后唤醒 | 状态自恢复 |
| 8 | 托盘 暂停/恢复/重启/退出 | 行为正确，退出后 Outlook 恢复原样 |
| 9 | 开机自启开关（默认关） | 勾选后任务启用并生效 |
| 10 | 单实例 | 二次启动不产生第二个托盘 |
| 11 | 晚启动（先开 Outlook 再启动程序） | 自动重启 olk 并注入 |
| 12 | Outlook 版本更新后 | 仍能注入或给出明确提示 |

---

## 13. 实施计划（里程碑）

- **M1 骨架**：单实例 + 托盘 + config + log + 状态机空转（托盘能显示状态、能退出）＋ 验证 `windows`/`tray-icon` 交叉编译可行。
- **M2 核心链路**：olkinject + olkhook + cdp + hide 串起来，**验证手动打开 Outlook 不杀重开即去广告**（最关键）。
- **M3 ETW + 状态机**：ETW 订阅、自适应、掉线/晚启动（自动重启）处理。
- **M4 部署完善**：计划任务模板、自启开关、托盘菜单全量、`--diagnose`。
- **M5 测试 + 迁移**：跑完测试矩阵；稳定后下线 Node 版与旧残留；重写 README。

---

## 14. 风险与对策

| 风险 | 对策 |
|---|---|
| Rust 重写 CDP/WS/ETW 有 bug | 用成熟 crate；以 Node 版为验收基准 A/B 对照；保留 Node 版回退 |
| 交叉编译缺 Windows 导入库（tray/COM 需 shell32/ole32…） | 早期 M1 先验证 `windows`/`tray-icon` 能否用 `windows-targets` 的 gnu 导入库链接；不行则自备 mingw 导入库或改 msvc 工具链 |
| 托盘事件循环与消息泵冲突 | 按 tray-icon 官方示例，重活丢 worker |
| ETW 会话权限不足 | 回退轮询（25ms）并记 warn |
| 杀软误报 | 说明文档；必要时签名；仅注入自家 olk |
| Outlook 大版本改动 hook 序言 | 检测序言，失败降级为"提示更新"，不崩溃 |

---

## 15. 决策纪要

- 2026-12-07：不追踪第二 olk 进程；上 ETW；晚启动自动重启；命名 OlkAdblock；默认不自启（用户自行开启）。

---

## 16. 实现状态（2026-12-08）

**里程碑全部完成（M1–M5）**，产物已部署到 `C:\Users\Loong\AppData\Local\OlkAdblock\`：

- M1 骨架 ✅：单实例（`CreateMutexW`）+ 托盘（tray-icon 0.28）+ config + log + 消息泵。
- M2 核心链路 ✅：olkinject（原生 Win32 注入）+ olkhook（inline hook `WebView2Loader!CreateCoreWebView2EnvironmentWithOptions`，vtable[3]/[4] 追加 `--remote-debugging-port=9223`）+ cdp（tungstenite 0.30）+ hide（V5 脚本）。实测：手动打开 Outlook 无需杀重开即可注入，CDP 起后隐藏生效。
- M3 ETW + 状态机 ✅（代码）：`NT Kernel Logger` + `EVENT_TRACE_FLAG_PROCESS`，回调仅 poke；空闲用 `NtQuerySystemInformation(SystemProcessInformation)` 枚举；晚启动（`has_child` 判定）45s 阈值自动重启抢窗口。
- M4 部署 ✅：托盘菜单（状态/打开 Outlook/暂停/开机自启/退出）；`--diagnose`；`--etw-test`（自检）；HKCU Run 自启（默认关）。
- M5 测试 + 迁移 ✅：`test_matrix.ps1` **8/8 PASS**；下线 Node 版（删 9 个旧文件、注销旧计划任务）；README 重写。

**关键实现说明**
- 编译：WSL Ubuntu 26.04（glibc 2.43，无 root），Rust 1.99.1 交叉编译 `x86_64-pc-windows-gnu`。工具链用 `~/sysroot`（dpkg-deb 提取 gcc-15 + mingw dlltool + 运行时 .so）、`rust-lld`、`self-contained` 导入库；bin 链接 `crt2.o`、dll 链接 `dllcrt2.o`（用目标级 `CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS` 区分，避免父目录 config 的 rustflags 被子 crate 继承）。
- 产物：`olkadblock.exe`(≈687KB) 部署为 `OlkAdblock.exe`；`olkhook.dll`(267KB) 部署为 `olk_hook.dll`。
- **ETW 需要管理员**：非提权运行时自动回退轮询并写日志 `etw: 非管理员，跳过 ETW，回退轮询`；提权运行时写 `etw: 已启用 NT Kernel Logger(...)`。功能一致（实测稳态 CPU 约 0.7% 单核）。
- 隐藏原理：识别列表里带「广告/廣告」标签的叶子文本，向上找高度 40–160px 的行容器（优先 `Ogt7j` 类），置 `data-olkhid` + `display:none`；MutationObserver 即时响应 + setInterval 保活，抗刷新/切页。
- `hide.rs` 会优先读取安装目录 `hide_script.js`（可覆盖内嵌版本）；更新脚本时两处都要改。

**已知限制**
- Outlook / WebView2 大版本更新可能改变 hook 序言或 DOM 结构，需重新适配（序言不匹配会安全降级、不崩溃）。
- 当前邮箱若没有正在投放的广告行，则“无广告可演示”；已用隔离模拟页验证隐藏逻辑（有/无广告行对比）。

---

## 17. 更新（2026-12-09）：网络层拦截广告域名 + 顶部广告位/Shimmer

**背景（域名实证）**：用 CDP 抓取刷新请求，确认「广告」与「邮件」**不是同一域名**——
- 邮件数据：`outlook.office.com`（+ 静态资源 `res.public.onecdn.static.microsoft`、`res.cdn.office.net`）
- 广告选单：`arc.msn.com/v4/api/selection?placement=…`
- 广告竞价：`msft-ssp.adnxs.com`、`msft-ssp-apac.adnxs.com`（Xandr）
- 同步/创意：`eb2.3lift.com`、`acdn.adnxs.com/dmp/async_usersync.html`、创意图托管 `cdn.taboola.com`、`images.archive-digger.com`
（旧结论「广告和邮件同域名」不成立：当时测的是「升级账户」卡片，与当前原生广告位不同源。）

**新增网络层拦截**（`src/cdp.rs`）：`attach_and_hide()` 在连接后调用 `Network.enable` + `Network.setBlockedURLs`，把 `config.adBlockDomains`（默认 11 个域名片段，支持 `*` 通配）拦在请求发出前；`config.blockAds` 总开关（默认 true）。日志写 `net-block: N ad patterns set`。只拦广告域名，不碰邮件域名。

**新增 V7 隐藏脚本**（`hide_script.js`，4028B）：在原有「广告/廣告」标签行（`Ogt7j`）基础上，增加隐藏①列表顶部空广告占位块（约 79px、含 Fluent Shimmer 骨架 `ms-Shimmer`，即用户看到的“长时间加载动效”）、②顶部「购买 Microsoft 365」推广按钮（`#owaBuyMicrosoft365Btn_container`）。V7 与网络拦截互为双保险。

**实测（2026-12-09）**：产品自身会话注入 + 网络拦截后刷新——广告域名请求被拦（`loadingFailed` `blockedReason=inspector` 共 12 次：arc.msn.com×5、adnxs×3、3lift×4），邮件列表 8 行正常加载（`gap=0`、`shimVis=0`、无广告行、无 Ogt7j 卡片）。截图 `docs/` 见更新。

**注意**：网络拦截依赖「页面由本工具注入并已附加 CDP」；正常使用（经 OlkAdblock 启动 Outlook）即满足。域名误拦可在 `adBlockDomains` 删除，或 `blockAds:false` 退回纯 DOM 隐藏。

**稳定性改进（同日）**：非管理员无 ETW 时轮询可能错过 161ms 注入窗口（`has_child` 判为 `late`）。原逻辑要等 45s 才重启；改为**检测到晚注入即立即重启抢窗口**（冷却 4s、最多 6 次），托盘「打开 Outlook」改为 `core::open_outlook_prearmed()`（**先 prearm 再拉起**，无重启更顺），已在运行的 olk 则 `core::request_restart()` 强制重启。实测直接打开 Outlook 约 2s 内即触发重启，随后随 Outlook 自身启动完成（WebView2 起 CDP）即 `RUNNING`。

**无黑框（GUI 子系统）**：`src/main.rs` 顶部加 `#![windows_subsystem = "windows"]`，exe 编译为 GUI 子系统（PE Subsystem=2），双击启动不再弹出命令窗口，只在托盘常驻；带 `--diagnose`/`--etw-test`/`--console` 时通过 `AttachConsole(ATTACH_PARENT_PROCESS)` 挂回父控制台以便查看输出（失败则 `AllocConsole`）。


---

## v1.3 变更（2026-12-09）
- 启动即要求管理员：exe 内嵌 requireAdministrator 清单（windres 编译 app.rc → 链接进 .rsrc），双击弹 UAC；另保留非管理员时经 UAC 重新拉起自身的兜底。
- 取消轮询回退：core 仅用 ETW（NT Kernel Logger + EVENT_TRACE_FLAG_PROCESS）发现 olk 进程；拿不到 ETW 则每 3s 重试，不退回 NtQuery 轮询。
- ETW 183（ERROR_ALREADY_EXISTS）：自动停止残留 NT Kernel Logger 会话后重试。
- 实测：管理员下 ETW 在 olk 进程创建约 1 秒内唤醒并早注入（late=false），全程无需重启 Outlook，直接 RUNNING；收件箱首行即邮件、无广告位/Shimmer。

