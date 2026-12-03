# Architecture Overview

## Backend (`src-tauri/src/`)
- **`system/`**: Reads `/etc/os-release`, kernel version, `XDG_SESSION_TYPE` / `WAYLAND_DISPLAY` / `DISPLAY`, checks PipeWire (`pw-cli`), PulseAudio (`ffmpeg -sources pulse`), GStreamer `pipewiresrc`, D-Bus XDG Portals, storage space (`statvfs`), and probes hardware encoders (`NVENC`, `VA-API`, `QSV`) with real 1-frame `lavfi` test encodes.
- **`audio/`**: Discovers microphones (`Audio/Source`) and output monitors (`Audio/Sink` `.monitor`) via PipeWire `pw-dump` and `ffmpeg -sources pulse`. Uses `libpulse-simple` C FFI (`pa_simple_new`/`pa_simple_read`/`pa_simple_write`) for low-latency RMS/peak dBFS live metering, 2-second mic test recording + playback, and pre-flight source verification.
- **`capture/`**:
  - Wayland ScreenCast & Screenshot via `ashpd` (`org.freedesktop.portal.ScreenCast` & `Screenshot`).
  - X11 monitor/window enumeration via `x11rb`.
  - Embedded WebSocket server (`127.0.0.1:47821`) receiving WebM chunks from the Chrome/Chromium MV3 extension.
- **`recording/`**: Segmented recording state machine (`Idle -> Preparing -> Recording <-> Paused -> Finalizing`) ensuring clean pause/resume without A/V drift or re-prompting Wayland portals, plus platform-aware floating controller exclusion.
- **`encoding/`**: Codec/container resolution, hardware acceleration args, 2-pass `palettegen`/`paletteuse` GIF pipeline, FFprobe metadata inspection, and JPEG thumbnail generation.
- **`editor/`**: Embedded HTTP/1.1 `206 Partial Content` Range media server, preview proxy transcoding, PCM waveform peak extraction, audio extraction, and multi-clip non-destructive FFmpeg render pipeline.

