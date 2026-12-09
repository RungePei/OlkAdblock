#!/usr/bin/env bash
# 用 7-Zip SFX(7zS.sfx) + config.txt + payload.7z 生成单文件安装程序 OlkAdblock-Setup-<ver>.exe
# 依赖：curl、p7zip(7z)。SFX 模块未缓存时会自动从 7-zip.org 下载 7z920_extra.7z。
set -euo pipefail

PROJ="$(cd "$(dirname "$0")/.." && pwd)"
VER="$(grep -m1 '^version' "$PROJ/Cargo.toml" | sed -E 's/.*"([^"]+)".*/\1/')"
OUT="$PROJ/dist/OlkAdblock-Setup-$VER.exe"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# SFX 模块（可通过 SFX_PATH 指定本地文件，避免联网）
SFX="${SFX_PATH:-}"
if [ -z "$SFX" ] || [ ! -f "$SFX" ]; then
  curl -fsSL -o "$WORK/extra.7z" https://www.7-zip.org/a/7z920_extra.7z
  7z x -y -o"$WORK/exx" "$WORK/extra.7z" >/dev/null
  SFX="$WORK/exx/7zS.sfx"
fi

# 组装载荷
STAGE="$WORK/stage"
mkdir -p "$STAGE"
for f in OlkAdblock.exe olk_hook.dll hide_script.js; do
  cp "$PROJ/dist/$f" "$STAGE/"
done
cp "$PROJ/README.md" "$STAGE/README.md"
cp "$PROJ/installer/config.sample.json" "$STAGE/config.sample.json"
cp "$PROJ/installer/install.cmd" "$STAGE/install.cmd"
cp "$PROJ/installer/install.ps1" "$STAGE/install.ps1"
cp "$PROJ/installer/uninstall.ps1" "$STAGE/uninstall.ps1"

( cd "$STAGE" && 7z a -t7z -mx=9 "$WORK/payload.7z" . >/dev/null )

# 拼接：SFX + 配置 + 载荷
cat "$SFX" "$PROJ/installer/config.txt" "$WORK/payload.7z" > "$OUT"
echo "built $OUT ($(stat -c%s "$OUT") bytes)"
