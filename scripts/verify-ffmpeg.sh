#!/usr/bin/env bash
set -euo pipefail

echo "=== Linux Recorder — FFmpeg & Multimedia Verification ==="

for bin in ffmpeg ffprobe gst-launch-1.0 gst-inspect-1.0 pw-dump wpctl; do
  if command -v "$bin" >/dev/null 2>&1; then
    echo "[OK] $bin -> $(command -v "$bin")"
  else
    echo "[MISSING] $bin"
  fi
done

echo ""
echo "--- FFmpeg Version ---"
ffmpeg -version | head -n 2

echo ""
echo "--- GStreamer PipeWire Plugin ---"
if gst-inspect-1.0 pipewiresrc >/dev/null 2>&1; then
  echo "[OK] pipewiresrc available"
else
  echo "[WARN] pipewiresrc not found (required for Wayland ScreenCast)"
fi

echo ""
echo "--- Available Video Encoders ---"
ffmpeg -hide_banner -encoders 2>/dev/null | grep -E "libx264|libx265|libsvtav1|libvpx|nvenc|vaapi|qsv" || true

