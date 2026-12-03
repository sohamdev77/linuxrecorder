#!/usr/bin/env bash
set -euo pipefail

echo "=== Linux Recorder — Dependency Installer ==="

if [ -f /etc/os-release ]; then
  . /etc/os-release
else
  echo "Cannot detect Linux distribution (/etc/os-release missing)."
  exit 1
fi

case "${ID:-}" in
  ubuntu|debian|pop|linuxmint|elementary)
    sudo apt-get update
    sudo apt-get install -y \
      build-essential \
      pkg-config \
      curl \
      libwebkit2gtk-4.1-dev \
      libgtk-3-dev \
      libayatana-appindicator3-dev \
      librsvg2-dev \
      libssl-dev \
      libxdo-dev \
      libpipewire-0.3-dev \
      libpulse-dev \
      libdbus-1-dev \
      libclang-dev \
      patchelf \
      ffmpeg \
      gstreamer1.0-tools \
      gstreamer1.0-pipewire \
      gstreamer1.0-plugins-base \
      gstreamer1.0-plugins-good \
      xdg-desktop-portal \
      wl-clipboard \
      xclip
    ;;
  fedora)
    sudo dnf install -y \
      @development-tools \
      pkgconf-pkg-config \
      webkit2gtk4.1-devel \
      gtk3-devel \
      libappindicator-gtk3-devel \
      librsvg2-devel \
      openssl-devel \
      xdotool-devel \
      pipewire-devel \
      pulseaudio-libs-devel \
      dbus-devel \
      clang-devel \
      patchelf \
      ffmpeg \
      gstreamer1-plugin-pipewire \
      gstreamer1-plugins-good \
      xdg-desktop-portal \
      wl-clipboard \
      xclip
    ;;
  arch|manjaro|endeavouros)
    sudo pacman -S --needed --noconfirm \
      base-devel \
      pkgconf \
      webkit2gtk-4.1 \
      gtk3 \
      libayatana-appindicator \
      librsvg \
      openssl \
      xdotool \
      pipewire \
      gst-plugin-pipewire \
      gst-plugins-good \
      libpulse \
      clang \
      patchelf \
      ffmpeg \
      xdg-desktop-portal \
      wl-clipboard \
      xclip
    ;;
  *)
    echo "Unsupported or unrecognized distro ID: ${ID:-unknown}."
    echo "Please install: webkit2gtk-4.1, gtk3, libayatana-appindicator3, librsvg, openssl, libpipewire, libpulse, ffmpeg, gstreamer1.0-pipewire, xdg-desktop-portal."
    exit 1
    ;;
esac

echo "=== Dependencies installed successfully ==="

