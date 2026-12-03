#!/usr/bin/env bash
set -euo pipefail

echo "=== Linux Recorder — Real System Performance Benchmark ==="
BIN="./src-tauri/target/release/linux-recorder"
if [ ! -x "$BIN" ]; then
  echo "Release binary not found at $BIN. Build first with: npx tauri build --bundles deb"
  exit 1
fi

TMP_OUT="/tmp/linux_recorder_bench_$$.mp4"
trap 'rm -f "$TMP_OUT"' EXIT

echo "1. Measuring App Idle CPU & RSS (5s sample)..."
"$BIN" >/dev/null 2>&1 &
APP_PID=$!
sleep 4
if kill -0 "$APP_PID" 2>/dev/null; then
  IDLE_STATS=$(ps -p "$APP_PID" -o %cpu=,rss= 2>/dev/null || echo "0.0 0")
  sleep 2
  IDLE_STATS2=$(ps -p "$APP_PID" -o %cpu=,rss= 2>/dev/null || echo "0.0 0")
  kill "$APP_PID" 2>/dev/null || true
  wait "$APP_PID" 2>/dev/null || true
  echo "   Idle sample 1 (%CPU, KB RSS): $IDLE_STATS"
  echo "   Idle sample 2 (%CPU, KB RSS): $IDLE_STATS2"
fi

echo "2. Measuring Real-Time Paced 1080p60 libx264 (-re, 6s)..."
ffmpeg -y -hide_banner -loglevel error -re \
  -f lavfi -i testsrc=duration=6:size=1920x1080:rate=60 \
  -f lavfi -i anullsrc=channel_layout=stereo:sample_rate=48000 \
  -t 6 -c:v libx264 -preset veryfast -crf 20 -pix_fmt yuv420p -c:a aac -b:a 192k \
  "$TMP_OUT" &
FF_PID=$!
sleep 3
if kill -0 "$FF_PID" 2>/dev/null; then
  ACT_STATS=$(ps -p "$FF_PID" -o %cpu=,rss= 2>/dev/null || echo "0.0 0")
  echo "   Active libx264 1080p60 (%CPU, KB RSS): $ACT_STATS"
fi
wait "$FF_PID" || true
echo "   Output file size: $(du -h "$TMP_OUT" | cut -f1)"
