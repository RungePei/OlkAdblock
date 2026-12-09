#!/bin/bash
# OlkAdblock 自包含构建脚本：全部源码在 /home/loong/code/olkadblock 内，就地编译，不依赖外部暂存目录。
set -e
SYS=/home/loong/sysroot
export PATH="$SYS/usr/bin:/home/loong/.cargo/bin:/usr/local/bin:/usr/bin:/bin"
export LD_LIBRARY_PATH=$SYS/usr/lib/x86_64-linux-gnu:$SYS/lib/x86_64-linux-gnu
PROJ=/home/loong/code/olkadblock
SC=/home/loong/.rustup/toolchains/stable-x86_64-pc-windows-gnu/lib/rustlib/x86_64-pc-windows-gnu/lib/self-contained
RLD=/home/loong/.rustup/toolchains/stable-x86_64-unknown-linux-gnu/lib/rustlib/x86_64-unknown-linux-gnu/bin/rust-lld

mkdir -p "$PROJ/dist"

# 1) 资源：manifest(requireAdministrator) + 图标
WINDRES=$SYS/usr/bin/x86_64-w64-mingw32-windres
( cd "$PROJ" && "$WINDRES" -I "$PROJ" app.rc -O coff -o app.res.o ) && echo "windres ok"

# 2) .cargo/config.toml：只放 linker，绝不放 rustflags（否则父子 crate 继承导致 crt2.o 与 dllcrt2.o 重复）
cat > "$PROJ/.cargo/config.toml" <<EOF
[target.x86_64-unknown-linux-gnu]
linker = "$SYS/cc-host.sh"

[target.x86_64-pc-windows-gnu]
linker = "$RLD"
EOF
mkdir -p "$PROJ/olkhook/.cargo"
cat > "$PROJ/olkhook/.cargo/config.toml" <<EOF
[target.x86_64-pc-windows-gnu]
linker = "$RLD"
EOF

echo "===== build BIN ====="
cd "$PROJ"
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS="-L $SC -C link-arg=$SC/crt2.o -C link-arg=$PROJ/app.res.o"
cargo build --release --target x86_64-pc-windows-gnu

echo "===== build DLL ====="
cd "$PROJ/olkhook"
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_RUSTFLAGS="-L $SC -C link-arg=$SC/dllcrt2.o"
cargo build --release --target x86_64-pc-windows-gnu

echo "===== collect to dist/ ====="
cp -f "$PROJ/target/x86_64-pc-windows-gnu/release/olkadblock.exe" "$PROJ/dist/OlkAdblock.exe"
cp -f "$PROJ/olkhook/target/x86_64-pc-windows-gnu/release/olkhook.dll" "$PROJ/dist/olk_hook.dll"
cp -f "$PROJ/hide_script.js" "$PROJ/dist/hide_script.js"
ls -l "$PROJ/dist"
echo "OK -> $PROJ/dist/OlkAdblock.exe"
