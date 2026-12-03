#!/usr/bin/env bash
set -euo pipefail

echo "Uninstalling Linux Recorder..."

if command -v dpkg >/dev/null 2>&1 && dpkg -s linux-recorder >/dev/null 2>&1; then
  sudo apt-get remove -y linux-recorder
  echo "Removed Debian package 'linux-recorder'."
fi

rm -f "$HOME/.local/bin/linux-recorder"
rm -f "$HOME/.local/share/applications/linux-recorder.desktop"
rm -f "$HOME/.local/share/icons/hicolor/512x512/apps/linux-recorder.png"
rm -f "$HOME/.local/share/icons/hicolor/scalable/apps/linux-recorder.svg"

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true

echo "Linux Recorder has been uninstalled."

