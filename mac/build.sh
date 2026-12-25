#!/bin/bash
# Builds Talkbox.app from the sources in this folder into $1.
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
APP="$1/Talkbox.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

# Some Macs have a compiler older than their default SDK, so use the first SDK that works.
TARGET="$(uname -m)-apple-macos11.0"
echo 'import AppKit' > "$1/probe.swift"
SDK=""
for s in "$(xcrun --show-sdk-path 2>/dev/null || true)" \
         "$(xcode-select -p)"/SDKs/MacOSX*.sdk \
         /Library/Developer/CommandLineTools/SDKs/MacOSX*.sdk; do
  [ -d "$s" ] || continue
  if swiftc -sdk "$s" -target "$TARGET" -typecheck "$1/probe.swift" >/dev/null 2>&1; then SDK="$s"; break; fi
done
if [ -z "$SDK" ]; then
  echo "NO_SDK: las herramientas de Apple de este Mac no coinciden entre si."
  sw_vers; swiftc --version 2>&1; ls /Library/Developer/CommandLineTools/SDKs || true
  exit 1
fi
echo "SDK: $SDK"
swiftc -O -sdk "$SDK" -target "$TARGET" "$SRC/main.swift" "$SRC/Clean.swift" -o "$APP/Contents/MacOS/Talkbox"
cp "$SRC/Info.plist" "$APP/Contents/Info.plist"
SET="$1/Talkbox.iconset"
mkdir -p "$SET"
for n in 16 32 128 256 512; do
  sips -z $n $n "$SRC/icon.png" --out "$SET/icon_${n}x${n}.png" >/dev/null
  sips -z $((n*2)) $((n*2)) "$SRC/icon.png" --out "$SET/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns "$SET" -o "$APP/Contents/Resources/Talkbox.icns"
codesign --force --sign - "$APP"
