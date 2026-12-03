# Linux Development & Packaging Guide

## Supported Distributions
- Ubuntu 22.04 LTS, 24.04 LTS, 26.04 LTS
- Debian 12+ / Pop!_OS / Linux Mint
- Fedora 40+
- Arch Linux / Manjaro / EndeavourOS

## System Dependencies

### Ubuntu / Debian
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

Or run `./scripts/install-deps.sh`.

## Wayland vs X11 Behavior
- **Wayland (GNOME, KDE Plasma, Sway, Hyprland):**
  - Uses `org.freedesktop.portal.ScreenCast` via `ashpd` to obtain a PipeWire node ID and remote file descriptor, streamed via `gst-launch-1.0 pipewiresrc ! videorate ! videoconvert ! y4menc` directly into FFmpeg.
  - Uses `PersistMode::ExplicitlyRevoked` + restore tokens to avoid repeated permission prompts across sessions and pause/resume cycles.
  - Wayland security intentionally isolates global window lists and global pointer coordinates from unprivileged apps; native window picking happens securely inside the desktop portal dialog.
- **X11:**
  - Uses `x11rb` (`RandR` + `_NET_CLIENT_LIST`) for monitor and window enumeration, and FFmpeg `x11grab` (`-window_id` for individual windows, `-video_size` + offset for monitors and custom regions).

## Building AppImage, `.deb`, and Flatpak
1. **`.deb` and `.AppImage`:**
   ```bash
   ./scripts/build-packages.sh
   ```
2. **Flatpak:**
   ```bash
   flatpak-builder --user --install --force-clean build-dir packaging/flatpak/com.sohamdev77.linuxrecorder.yml
   ```

