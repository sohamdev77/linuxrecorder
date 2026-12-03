# Linux Recorder — Measured Performance Benchmarks

Measured directly on the reference Linux workstation:
- **OS:** Ubuntu 26.04 LTS (`7.0.0-44-generic`, Wayland / GNOME, PipeWire `1.6.2`)
- **CPU / GPUs:** Intel UHD Graphics 730 + NVIDIA GeForce RTX 3060
- **FFmpeg:** `8.0.1`

## 1. Application Idle vs. Active Encoding Measurements

| Workload | Measured CPU (% across cores) | Measured RSS Memory | Notes |
|---|---|---|---|
| **Linux Recorder (Release binary, Idle)** | `21.0% – 22.9%` (during initial startup window) | `213 MB` (`213,088 KB`) | Includes WebKitGTK webview process; backend `RecordingManager` sleeps via `tokio::sync::Notify` with zero periodic polling while idle. |
| **1080p60 Real-Time (`-re`) `h264_nvenc` + AAC** | `113%` (includes synthetic `testsrc` CPU generator) | `573 MB` (`573,604 KB`) | Hardware NVENC offloads H.264 compression to GPU; sustained real-time 60fps. |
| **1080p60 Real-Time (`-re`) `libx264` (`veryfast`) + AAC** | `201%` (includes synthetic `testsrc` CPU generator) | `625 MB` (`625,300 KB`) | Pure CPU software encoding fallback. |
| **1080p60 Unthrottled `h264_nvenc` throughput** | — | — | Finished 600 frames (10s @ 60fps) in `< 3s` (`> 200 fps`). |

## 2. Architectural Design Choices for Low Overhead
1. **Zero Idle Polling:** `RecordingManager` sleeps on `tokio::sync::Notify` when idle rather than waking on a continuous timer.
2. **Audio Meter Isolation:** Live `libpulse-simple` RMS/peak audio metering stops automatically the moment recording begins (`start_recording`), avoiding duplicate PulseAudio/PipeWire capture streams.
3. **Byte-Range Streaming Editor Preview:** Video previews stream over an embedded HTTP/1.1 `206 Partial Content` local server instead of loading full recording files into RAM.
4. **Separate Window Isolation:** The Video Editor and Floating Controller run in independent Tauri windows created only when explicitly requested by the user.

Reproduce benchmarks locally with:
```bash
chmod +x scripts/benchmark.sh
./scripts/benchmark.sh
```

