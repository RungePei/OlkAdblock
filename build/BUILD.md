# 构建说明（WSL 交叉编译 x86_64-pc-windows-gnu）

本工程 `/home/loong/code/olkadblock` 是**唯一权威源码目录**（源码 + 构建脚本 + 文档都在这里）。

## 目录
```
olkadblock/
  README.md                 # 项目说明（最外层）
  Cargo.toml
  hide_script.js            # 注入到页面的隐藏脚本
  app.rc / app.ico / olkadblock.exe.manifest   # 资源（图标 + 管理员清单）
  src/*.rs                   # 主程序（ETW / CDP / 托盘 / 配置）
  olkhook/Cargo.toml
  olkhook/src/lib.rs         # 注入钩子 DLL
  build/build_m2.sh          # 一键构建（就地编译）
  build/cc-host.sh           # host C 链接器包装（指向 ~/sysroot 的 gcc-15）
  build/BUILD.md
  docs/                      # 设计文档、效果图
  tools/                     # 诊断脚本（CDP 探测/截图）
  dist/                      # 构建产物输出（OlkAdblock.exe / olk_hook.dll / hide_script.js）
```

## 一键构建
```bash
bash /home/loong/code/olkadblock/build/build_m2.sh
```
产物输出到 `dist/`：`OlkAdblock.exe`、`olk_hook.dll`（部署时两文件同目录，DLL 名字不能改）、`hide_script.js`。

## 环境前提（WSL2 Ubuntu，无需 root）
- Rust stable（本机 1.99.1）+ `rustup target add x86_64-pc-windows-gnu` + `rustup component add rust-mingw`
- host 构建脚本需要 C 链接器：本机用 `~/sysroot`（dpkg-deb 从 apt 提取 gcc-15，见 `build/cc-host.sh`）
- `x86_64-w64-mingw32-dlltool`（windows crate raw-dylib 需要）：`~/sysroot/usr/bin/`
- 运行时库 `libc.so.6 / libm.so.6 / ... / ld-linux-x86-64.so.2` 按绝对路径放入 `~/sysroot`

## 关键坑
- `.cargo/config.toml` **只放 linker、不要放 rustflags**：否则父目录配置被 `olkhook` 子 crate 继承，`crt2.o` 与 `dllcrt2.o` 同时链入 → 重复符号 `atexit` / `WinMain` 未定义。bin 与 dll 分别用环境变量 `CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS` 指定 `crt2.o` / `dllcrt2.o`。
- ETW 需要管理员；普通权限自动回退轮询，功能一致。
