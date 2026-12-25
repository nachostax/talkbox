#!/bin/bash
# Downloads, builds and installs Talkbox, then pins it to the Dock.
set -euo pipefail
if ! xcode-select -p >/dev/null 2>&1; then
  xcode-select --install || true
  echo "Instala las herramientas de Apple (ventana que se acaba de abrir) y vuelve a pegar el comando."
  exit 1
fi
WORK="$(mktemp -d)"
curl -fsSL https://github.com/nachostax/talkbox/archive/refs/heads/main.tar.gz | tar -xz -C "$WORK"
bash "$WORK/talkbox-main/mac/build.sh" "$WORK/out"
DEST=/Applications
[ -w "$DEST" ] || DEST="$HOME/Applications"
mkdir -p "$DEST"
pkill -x Talkbox || true
for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -x Talkbox >/dev/null || break; sleep 0.5; done
rm -rf "$DEST/Talkbox.app"
cp -R "$WORK/out/Talkbox.app" "$DEST/"
DOCK="$(defaults read com.apple.dock persistent-apps 2>/dev/null || true)"
if [[ "$DOCK" != *Talkbox.app* ]]; then
  defaults write com.apple.dock persistent-apps -array-add "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>$DEST/Talkbox.app</string><key>_CFURLStringType</key><integer>0</integer></dict></dict></dict>"
  killall Dock
fi
sleep 1
open "$DEST/Talkbox.app" || { sleep 3; open "$DEST/Talkbox.app"; }
echo "Listo. Talkbox está en tu Dock."
