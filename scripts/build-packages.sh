#!/usr/bin/env bash
set -euo pipefail

echo "=== Building Linux Recorder (.deb and .AppImage) ==="
npm ci
npm run build
npx tauri build --bundles deb,appimage

echo ""
echo "Built bundles:"
find src-tauri/target/release/bundle -maxdepth 3 -type f \( -name "*.deb" -o -name "*.AppImage" \) 2>/dev/null || true

