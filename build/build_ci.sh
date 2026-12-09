#!/usr/bin/env bash
# 在 Linux / GitHub Actions(ubuntu) 上交叉编译 Windows 版 OlkAdblock。
# 依赖：rust(stable) + target x86_64-pc-windows-gnu、mingw-w64 的 gcc/windres、系统 cc。
set -euo pipefail

PROJ="$(cd "$(dirname "$0")/.." && pwd)"
TARGET="x86_64-pc-windows-gnu"

# 用系统 mingw gcc 作为 Windows 目标链接器；用系统 cc 作为 host 链接器
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER="x86_64-w64-mingw32-gcc"
export CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER="cc"

mkdir -p "$PROJ/dist"

# 1) 资源：清单(requireAdministrator) + 图标
x86_64-w64-mingw32-windres -I "$PROJ" "$PROJ/app.rc" -O coff -o "$PROJ/app.res.o"

# 2) 主程序 EXE（链接资源对象）
echo "===== build BIN ====="
cd "$PROJ"
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS="-C link-arg=$PROJ/app.res.o"
cargo build --release --target "$TARGET"

# 3) 注入钩子 DLL（独立包，不能用 app.res.o）
echo "===== build DLL ====="
unset CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS
cd "$PROJ/olkhook"
cargo build --release --target "$TARGET"

# 4) 汇总产物
echo "===== collect to dist/ ====="
cp -f "$PROJ/target/$TARGET/release/olkadblock.exe" "$PROJ/dist/OlkAdblock.exe"
cp -f "$PROJ/olkhook/target/$TARGET/release/olkhook.dll" "$PROJ/dist/olk_hook.dll"
cp -f "$PROJ/hide_script.js" "$PROJ/dist/hide_script.js"
ls -l "$PROJ/dist"
echo "OK -> $PROJ/dist/OlkAdblock.exe"
