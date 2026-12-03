# Linux Recorder

**A native-feeling, all-in-one Linux screen recording and non-destructive video editing application.**

Built with **Tauri 2**, **Rust**, **React**, **TypeScript**, **Tailwind CSS**, **PipeWire**, **XDG Desktop Portal**, **X11**, and **FFmpeg**.

> **Linux-only by design.** Designed for Ubuntu 22.04 / 24.04 / 26.04+, Debian, Fedora, and Arch Linux across both **Wayland** and **X11** sessions.

---

## Key Features

### 1. Recording Modes
- **Full Screen Recording**: Multi-monitor aware with monitor selection, resolution scaling, and 24–120 FPS capture.
- **Window Recording**: Capture an individual application window (VS Code, terminals, Chrome, Firefox, etc.) independently of unrelated desktop activity.
- **Browser Window & True Browser Tab Recording**:
  - *Browser Window* captures an isolated browser window.
  - *Browser Tab* connects to the included MV3 Chrome/Chromium extension (`browser-extension/`) over local WebSocket (`ws://127.0.0.1:47821`) using `chrome.tabCapture` + `MediaRecorder` to record **only** the selected tab's viewport and tab audio.
- **Custom Region Recording**: Interactive fullscreen overlay to draw, drag, resize, and lock aspect ratios (`16:9`, `9:16`, `1:1`, `4:3`, or custom dimensions).

### 2. Robust Audio Capture System
- **Microphone Capture**: Auto-detects PipeWire / PulseAudio input sources, live RMS & peak dBFS input meter (`libpulse-simple`), software gain slider, mute toggle, and a 2-second record-and-playback microphone test.
- **System Audio Capture**: Auto-detects PipeWire / PulseAudio output sinks and `.monitor` sources with independent volume and mute controls.
- **4 Track Routing Modes**:
  1. Microphone Only
  2. System Audio Only
  3. Microphone + System Audio Mixed (`amix` with wallclock timestamp sync & `aresample=async=1`)
  4. Separate Audio Tracks (recorded as distinct audio streams in MKV / MP4 / MOV)
- **Strict Preflight Checks**: Verifies enabled audio sources before capture starts — never silently produces a silent video when audio was enabled.

### 3. Cursor Controls & Floating Controller Exclusion
- Independent cursor visibility toggle (`CursorMode::Hidden` on Wayland Portal / `-draw_mouse 0` on X11) plus click highlight and spotlight configuration.
- **Floating Recording Controller**: Always-on-top compact pill bar with Start / Pause / Resume / Stop, live elapsed timer, and mic/system audio status.
- **Controller Exclusion**:
  - Window / Browser Tab captures target only the source surface.
  - Region captures position the controller outside the capture rectangle.
  - Multi-monitor fullscreen moves the controller to a secondary monitor.
  - Single-monitor fullscreen docks the controller to the system tray (accessible via tray menu & shortcuts) so it never flickers or enters the recorded video.

### 4. Output Formats, Hardware Acceleration & GIF
- **Containers**: `MP4`, `MKV`, `WebM`, `MOV`, `AVI`, `GIF`
- **Codecs**: `H.264`, `H.265 / HEVC`, `AV1`, `VP9`, `VP8`
- **Hardware Acceleration**: Auto-probed `NVENC`, `VA-API`, and `Intel QSV` (verified via real 1-frame FFmpeg initialization test) with clean software fallback.
- **Animated GIF**: Two-pass `palettegen` + `paletteuse` with configurable FPS reduction and scaling.

### 5. Built-in Non-Destructive Video Editor
- Preview monitor backed by an embedded Rust HTTP/1.1 `206 Partial Content` Range streaming server (with automatic preview proxy generation for MKV/AVI).
- Multi-track timeline with real FFmpeg-decoded audio waveforms, playhead scrubbing, and zoom.
- **Editing Tools**: Trim, Split at Playhead, Cut, Merge multiple clips, Crop, Resize, Rotate (`90°/180°/270°`), Playback Speed (`0.25x–4x` with chained `atempo`), Video & Audio Fade In/Out, Text Overlays (`drawtext`), Shape Highlight Overlays (`drawbox`), Background Music Track, Extract Audio (`MP3/WAV/AAC/FLAC`), and Export Selected Range.

### 6. Library, Screenshots, Presets & Diagnostics
- **Recording Library**: Thumbnails, resolution, FPS, audio track count, search, sort, rename, delete, preview, quick transcode, and open folder.
- **Screenshots**: Full screen, selected window, or custom region saved as `PNG`, `JPG`, or `WebP`, with optional Wayland (`wl-copy`) / X11 (`xclip`) clipboard copy.
- **9 Built-in Presets + Custom Presets**: Developer Tutorial, YouTube Recording, Online Course, Presentation, Gaming, Browser Tutorial, Quick GIF, High Quality, Low File Size.
- **Diagnostics**: Checks Linux distro, kernel, desktop environment, X11 vs Wayland, PipeWire, PulseAudio, GStreamer `pipewiresrc`, FFmpeg/FFprobe, XDG Portals, live-probed hardware encoders, and free storage.

---

## Project Architecture

```text
├── src/                        # React + TypeScript + Tailwind + Zustand frontend
│   ├── components/             # Sidebar, AudioMeterBar, ControllerOverlay, RegionSelectorOverlay
│   ├── pages/                  # Home, Recorder, Editor, Recordings, Screenshots, Settings
│   ├── store/                  # Zustand global application state
│   └── lib/                    # Tauri IPC wrappers & formatters
├── src-tauri/src/              # Rust backend
│   ├── capture/                # Wayland XDG Portal + PipeWire, X11 x11rb, Screenshots, WS Tab Hub
│   ├── audio/                  # PipeWire pw-dump discovery & libpulse-simple FFI live meter / test
│   ├── recording/              # Segmented Pause/Resume state machine & controller exclusion
│   ├── encoding/               # FFmpeg / FFprobe codec selection, HW accel, 2-pass GIF
│   ├── editor/                 # HTTP Range media server, waveforms, non-destructive FFmpeg render
│   ├── system/                 # Linux OS, session, portal, storage, and encoder probing
│   └── library/                # Recordings & screenshots library management
├── browser-extension/          # Chrome/Chromium MV3 extension for true browser tab capture
├── packaging/                  # .desktop entry & Flatpak manifest
├── scripts/                    # Dependency installer, FFmpeg verifier, package builder
└── docs/                       # Architecture & Linux development documentation
```

---

## Quick Start (Linux)

### 1. Install System Dependencies
Run the included setup script (supports Ubuntu/Debian, Fedora, and Arch Linux):

```bash
./scripts/install-deps.sh
```

Verify FFmpeg, GStreamer PipeWire, and audio tools:

```bash
./scripts/verify-ffmpeg.sh
```

### 2. Run in Development Mode
```bash
npm install
npx tauri dev
```

### 3. Build Native Linux Packages (`.deb` & `.AppImage`)
```bash
./scripts/build-packages.sh
```

Bundles are written to `src-tauri/target/release/bundle/`.

### 4. Browser Tab Capture Extension Setup
1. Open `chrome://extensions` (or `chromium://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `browser-extension/` directory.
4. On any tab you want to record, click the extension icon → **Connect Active Tab**, then select **Browser Tab** mode in Linux Recorder.

---

## Running Tests

```bash
npm run build
cd src-tauri && cargo test
```

## License

MIT License — see [LICENSE](LICENSE).

