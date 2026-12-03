# Linux Recorder

<p align="center">
  <img src="assets/logo.svg" alt="Linux Recorder Logo" width="96" height="96" />
</p>

**A lightweight, performance-first Linux desktop screen recorder and separate non-destructive video editor.**

Built with **Rust**, **Tauri 2**, **React**, **TypeScript**, **Tailwind CSS**, **PipeWire**, **XDG Desktop Portal**, **X11**, and **FFmpeg**.

---

## A. Introduction

**Linux Recorder** is a Linux-only desktop recording utility engineered to solve common desktop recording pain points—missing microphone or system audio, frozen UIs, floating controls showing up inside recordings, bloated memory consumption, and lack of built-in post-recording editing.

Its design separates responsibilities cleanly:
- A minimal, fast **Recording Dashboard** (`Only Screen`, `Screen + Camera`, `Only Camera`, and 4 clear audio modes).
- A **hidden-by-default Floating Recording Controller** activated on demand via global keyboard shortcut (`Ctrl+Shift+R`).
- A **native Rust + PipeWire + FFmpeg recording engine** completely independent of frontend rendering.
- A **separate Video Editor window** opened only when you explicitly click **Edit**.

---

## B. Features

### Implemented & Verified
- **Capture Targets:**
  - **Only Screen:** Full screen, individual monitor selection, application window, custom region (with interactive overlay & aspect ratios `16:9`, `9:16`, `1:1`, `4:3`, custom), browser window, and browser tab capture via the included Chrome/Chromium MV3 extension (`browser-extension/`).
  - **Screen + Camera:** Picture-in-Picture V4L2 camera overlay onto screen capture with configurable corner placement.
  - **Only Camera:** Direct V4L2 camera recording with audio.
- **Audio System:**
  - 4 clear audio modes: **None**, **Microphone**, **System + Microphone**, **System**.
  - Live PipeWire / PulseAudio device detection (`pw-dump` + `ffmpeg -sources pulse`), live RMS/peak dBFS meter (`libpulse-simple`), software gain, individual mutes, 2-second record-and-playback microphone test, and **Separate Audio Tracks** in MKV / MP4 / MOV.
  - Strict pre-flight verification before recording starts (never silently produces a silent recording when audio is enabled).
- **Cursor Controls:** Show/hide mouse cursor (`CursorMode::Hidden` on Wayland Portal / `-draw_mouse 0` on X11) and click highlight / spotlight preferences.
- **Floating Controller & Exclusion:** Hidden by default; toggled with `Ctrl+Shift+R`; excluded via target window/tab isolation, outside-region placement, secondary monitor placement, or system-tray docking on single-monitor fullscreen.
- **Global Keyboard Shortcuts:** Configurable shortcuts with conflict/invalid validation, reset to defaults, X11 hotkey registration, and Wayland `org.freedesktop.portal.GlobalShortcuts` integration with honest fallback reporting.
- **Export Formats & Codecs:** Genuine FFmpeg muxing/encoding for **MP4, MKV, WebM, MOV, AVI, and 2-pass palette-optimized GIF** using **H.264, H.265/HEVC, AV1, VP9, and VP8**, plus live-probed **NVENC / VA-API / QSV** hardware acceleration.
- **Separate Non-Destructive Video Editor:** Opens in a separate window only when requested; streams previews via an embedded HTTP Byte-Range server; supports Trim, Split, Cut, Merge, Crop, Resize, Rotate, Playback Speed (`0.25x–4x`), Text & Shape Overlays, Video/Audio Fades, Background Music, Audio Extraction, and Segment Export.
- **Recording Library & Screenshots:** Thumbnails, search, sort, rename, delete, preview, quick export, and PNG/JPG/WebP screenshots with Wayland (`wl-copy`) / X11 (`xclip`) clipboard copy.

### Platform Notes & Limitations
- On **Wayland**, compositor security isolates global window lists and silent global shortcuts; native window picking uses the secure XDG Desktop Portal dialog, and global hotkeys use `org.freedesktop.portal.GlobalShortcuts` where supported by your compositor or fall back to in-app/tray controls.
- On **Wayland**, real-time global pointer click-highlight overlays require compositor/portal cursor metadata or `input` permissions; cursor visibility hiding (`Hidden` vs `Embedded`) is natively supported via the portal.

---

## C. Installation

### Quick Install as a Desktop App (Recommended)

Install **Linux Recorder** directly from GitHub in one command (automatically installs the native desktop launcher, application icons, binary, and runtime dependencies):

```bash
curl -fsSL https://raw.githubusercontent.com/sohamdev77/linuxrecorder/main/install.sh | bash
```

- **No-root / user-local desktop app install (`~/.local`):**
  ```bash
  curl -fsSL https://raw.githubusercontent.com/sohamdev77/linuxrecorder/main/install.sh | bash -s -- --user
  ```
- **Or download `.deb` / `.AppImage` / `.tar.gz` directly** from [GitHub Releases](https://github.com/sohamdev77/linuxrecorder/releases/latest) and install on Ubuntu/Debian with:
  ```bash
  sudo apt install ./linux-recorder_amd64.deb
  ```
- **Uninstall anytime:**
  ```bash
  curl -fsSL https://raw.githubusercontent.com/sohamdev77/linuxrecorder/main/uninstall.sh | bash
  ```

### Building from Source — System Dependencies

#### Ubuntu / Debian
```bash
sudo apt-get update && sudo apt-get install -y \
  build-essential pkg-config curl \
  libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev \
  librsvg2-dev libssl-dev libxdo-dev libpipewire-0.3-dev \
  libpulse-dev libdbus-1-dev libclang-dev patchelf \
  ffmpeg gstreamer1.0-tools gstreamer1.0-pipewire \
  gstreamer1.0-plugins-base gstreamer1.0-plugins-good \
  xdg-desktop-portal wl-clipboard xclip
```

### Fedora
```bash
sudo dnf install -y \
  @development-tools pkgconf-pkg-config \
  webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel \
  librsvg2-devel openssl-devel xdotool-devel pipewire-devel \
  pulseaudio-libs-devel dbus-devel clang-devel patchelf \
  ffmpeg gstreamer1-plugin-pipewire gstreamer1-plugins-good \
  xdg-desktop-portal wl-clipboard xclip
```

### Arch Linux
```bash
sudo pacman -S --needed --noconfirm \
  base-devel pkgconf webkit2gtk-4.1 gtk3 libayatana-appindicator \
  librsvg openssl xdotool pipewire gst-plugin-pipewire gst-plugins-good \
  libpulse clang patchelf ffmpeg xdg-desktop-portal wl-clipboard xclip
```

Or run the automated installer script:
```bash
./scripts/install-deps.sh
./scripts/verify-ffmpeg.sh
```

---

## D. How to Use Linux Recorder

1. **Install Linux Recorder** (via `.deb`, `.AppImage`, Flatpak, or `npx tauri dev`).
2. **Open the application** — the clean Recording Dashboard appears immediately.
3. **Select what to capture** in *"What do you want to capture?"*: choose **Only Screen**, **Screen + Camera**, or **Only Camera**, then pick Entire Screen, Application Window, Custom Region, Browser Window, or Browser Tab.
4. **Select audio** in *"Record audio?"*: choose **None**, **Microphone**, **System + Microphone**, or **System**, pick your devices, check the live meter, or click **Test Mic**.
5. **Configure cursor visibility** using the **Cursor** and **Click Highlight** toggles (and expand format/FPS/codec options if desired).
6. Click **Start Recording** (approve the XDG Portal prompt if on Wayland).
7. **Use `Ctrl+Shift+R`** whenever you want to show or hide the compact floating recording controller.
8. **Pause or stop recording** using the dashboard, tray icon, floating controller, or `Ctrl+Shift+P` / `Ctrl+Shift+S`.
9. **Find the saved recording** in the completion notification banner (or via **☰ → Recording Library**).
10. **Open the editor manually** by clicking **Edit** in the completion banner or Recording Library (the editor never interrupts or auto-opens).
11. **Export the edited video** to MP4, MKV, WebM, MOV, AVI, or GIF.

---

## E. Keyboard Shortcuts

| Action | Default Shortcut |
|---|---|
| Show / hide floating controller bar | `Ctrl+Shift+R` |
| Start recording | `Ctrl+Shift+Return` (`Enter`) |
| Pause / resume recording | `Ctrl+Shift+P` |
| Stop recording | `Ctrl+Shift+S` |
| Take full-screen screenshot | `Ctrl+Shift+4` |

To customize shortcuts: open **☰ → Settings & Shortcuts → 5. Keyboard Shortcuts**, click **Record Key** next to any action, press your new combination, and click **Apply Shortcuts**. Invalid combinations and duplicate conflicts are rejected automatically, and **Reset Defaults** restores the defaults above.

---

## F. Audio Configuration Guide

- **PipeWire (Recommended):** Modern Ubuntu (22.10+), Fedora, and Arch run PipeWire with `pipewire-pulse`. Linux Recorder queries `pw-dump` for native PipeWire nodes and captures via PulseAudio compatibility (`ffmpeg -f pulse`).
- **Selecting Microphones & System Audio:** Microphones appear under `Microphone`, while output playback monitors (`*.monitor`) appear under `System Audio Output Monitor`.
- **Troubleshooting Missing Audio:**
  - Ensure `pipewire` and `wireplumber` are running (`wpctl status`).
  - If your microphone reads `-60.0 dBFS`, verify hardware mute switches and adjust the gain slider, then run **Test Mic**.
  - For separate mic & desktop tracks in editing, choose **System + Microphone**, enable **Record Mic & System as separate audio tracks**, and use **MKV**, **MP4**, or **MOV**.

---

## G. Wayland vs X11

| Capability | Wayland | X11 |
|---|---|---|
| Full Screen / Monitor Capture | XDG Desktop Portal + PipeWire (`gst-launch-1.0 pipewiresrc`) | FFmpeg `x11grab` |
| Window Capture | Portal interactive window picker (with restore tokens) | Direct `_NET_CLIENT_LIST` + `-window_id` |
| Custom Region | Portal monitor stream + FFmpeg `crop` | Direct `x11grab` region offset/size |
| Cursor Hiding | Native via `CursorMode::Hidden` | Native via `-draw_mouse 0` |
| Global Shortcuts | `org.freedesktop.portal.GlobalShortcuts` (or in-app fallback) | Direct X11 global hotkey hook |
| Controller Exclusion | Window/Tab/Region/Multi-monitor/Tray docking | Window/Tab/Region/Multi-monitor/Tray docking |

---

## H. Video Editor Guide

1. Click **Edit** on a finished recording banner, in **Recording Library**, or open **☰ → Video Editor** to launch the separate Editor window.
2. Original recordings on disk are **never modified** (all trims, splits, speed changes, crops, rotations, fades, text/shape overlays, and background music are non-destructive until **Export Video**).
3. Use **Split** at the playhead to divide clips, **Cut** to remove unwanted segments, **Merge Clip** to append another recording, or **Extract Audio Track** to export standalone MP3/WAV/AAC/FLAC audio.

---

## I. Troubleshooting

- **No microphone detected:** Check `wpctl status` and physical USB/3.5mm connections; click **Refresh** in the capture card.
- **No system audio:** Ensure an output sink exists in `wpctl status` and you selected its `.monitor` source.
- **Black screen on Wayland:** Ensure `xdg-desktop-portal`, `xdg-desktop-portal-gnome` (or `-kde`/`-wlr`), and `gstreamer1.0-pipewire` (`gst-inspect-1.0 pipewiresrc`) are installed and running.
- **Window capture unavailable:** On Wayland, leave the window dropdown on Portal Picker and choose the target window in your compositor's permission dialog when starting.
- **Shortcut not working on Wayland:** Some Wayland compositors require approving or binding global shortcuts inside System Settings (`GlobalShortcuts` portal). Check **Settings → 5. Keyboard Shortcuts** for live per-binding status.
- **FFmpeg not found / Hardware encoding unavailable:** Run `./scripts/verify-ffmpeg.sh` or check **Settings → 8. Advanced & Diagnostics** to inspect verified encoders (`NVENC`, `VA-API`, `QSV`).

---

## J. Use Linux Recorder Responsibly

You are responsible for ensuring you have the right and permission to record any content, conversation, or screen activity. When using Linux Recorder:

- **Obtain consent** before recording other people in calls, meetings, streams, or shared sessions.
- **Respect privacy and confidential information** (credentials, API keys, personal data, private messages).
- **Follow workplace, educational, and organizational recording policies.**
- **Respect copyright and intellectual property** rights.
- **Avoid recording sensitive personal information** without explicit authorization.
- **Comply with all applicable laws** in your jurisdiction regarding audio/video recording and consent.

---

## K. Developer Documentation

### Architecture & Structure
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/LINUX_DEVELOPMENT.md](docs/LINUX_DEVELOPMENT.md), and [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

```text
├── src/                        # Minimal React + TypeScript + Tailwind + Zustand UI
├── src-tauri/src/              # Rust backend (capture, audio, recording, shortcuts, encoding, editor, system, library)
├── src-tauri/tests/            # Rust unit & integration pipeline tests
├── browser-extension/          # Chrome/Chromium MV3 tab capture extension
├── packaging/                  # Desktop entry & Flatpak manifest
├── scripts/                    # Dependency installer, FFmpeg check, benchmarks, .deb/.AppImage builder
└── .github/workflows/ci.yml    # GitHub Actions Linux CI
```

### Build & Test Commands
```bash
npm install
npm run build
cd src-tauri && cargo test -- --nocapture
./scripts/build-packages.sh
```

## License

MIT — see [LICENSE](LICENSE).
