#!/bin/bash
# Builds Talkbox.app from the sources in this folder into $1.
set -euo pipefail
SRC="$(cd "$(dirname "$0")" && pwd)"
APP="$1/Talkbox.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
swiftc -O "$SRC/main.swift" -o "$APP/Contents/MacOS/Talkbox"
cp "$SRC/Info.plist" "$APP/Contents/Info.plist"
SET="$1/Talkbox.iconset"
mkdir -p "$SET"
for n in 16 32 128 256 512; do
  sips -z $n $n "$SRC/../icon-512.png" --out "$SET/icon_${n}x${n}.png" >/dev/null
  sips -z $((n*2)) $((n*2)) "$SRC/../icon-512.png" --out "$SET/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns "$SET" -o "$APP/Contents/Resources/Talkbox.icns"
codesign --force --sign - "$APP"
