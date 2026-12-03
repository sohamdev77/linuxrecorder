#!/usr/bin/env bash
set -euo pipefail

REPO="sohamdev77/linuxrecorder"
APP_NAME="Linux Recorder"
BIN_NAME="linux-recorder"
MODE="auto"

for arg in "$@"; do
  case "$arg" in
    --user) MODE="user" ;;
    --deb) MODE="deb" ;;
    --tarball) MODE="tarball" ;;
    --from-source) MODE="source" ;;
    -h|--help)
      cat <<'EOF'
Linux Recorder Installer

Usage:
  curl -fsSL https://raw.githubusercontent.com/sohamdev77/linuxrecorder/main/install.sh | bash
  curl -fsSL https://raw.githubusercontent.com/sohamdev77/linuxrecorder/main/install.sh | bash -s -- --user

Options:
  --user         Install into ~/.local (no root required for app binary/desktop icon)
  --deb          Force .deb package install (Ubuntu / Debian)
  --tarball      Force portable tarball desktop-app install
  --from-source  Clone and compile from source instead of downloading a release
EOF
      exit 0
      ;;
  esac
done

echo "============================================"
echo "  Installing $APP_NAME"
echo "============================================"

ARCH="$(uname -m)"
if [ "$ARCH" != "x86_64" ] && [ "$ARCH" != "amd64" ]; then
  echo "Prebuilt binaries currently target x86_64/amd64 (detected: $ARCH). Falling back to --from-source."
  MODE="source"
fi

DISTRO_ID=""
DISTRO_LIKE=""
if [ -f /etc/os-release ]; then
  . /etc/os-release
  DISTRO_ID="${ID:-}"
  DISTRO_LIKE="${ID_LIKE:-}"
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

install_runtime_deps_non_deb() {
  case "$DISTRO_ID" in
    fedora)
      sudo dnf install -y ffmpeg gstreamer1-plugin-pipewire gstreamer1-plugins-good \
        webkit2gtk4.1 gtk3 pipewire pulseaudio-libs xdg-desktop-portal wl-clipboard xclip || true
      ;;
    arch|manjaro|endeavouros)
      sudo pacman -S --needed --noconfirm ffmpeg gst-plugin-pipewire gst-plugins-good \
        webkit2gtk-4.1 gtk3 pipewire libpulse xdg-desktop-portal wl-clipboard xclip || true
      ;;
  esac
}

install_user_desktop_app_from_tarball() {
  local tar_url="$1"
  echo "Downloading $APP_NAME release archive..."
  curl -fL --progress-bar "$tar_url" -o "$TMP_DIR/linux-recorder.tar.gz"
  tar -xzf "$TMP_DIR/linux-recorder.tar.gz" -C "$TMP_DIR"

  local bin_dir="$HOME/.local/bin"
  local app_dir="$HOME/.local/share/applications"
  local icon_png_dir="$HOME/.local/share/icons/hicolor/512x512/apps"
  local icon_svg_dir="$HOME/.local/share/icons/hicolor/scalable/apps"

  mkdir -p "$bin_dir" "$app_dir" "$icon_png_dir" "$icon_svg_dir"

  install -m 755 "$TMP_DIR/linux-recorder" "$bin_dir/$BIN_NAME"
  [ -f "$TMP_DIR/icon-512.png" ] && install -m 644 "$TMP_DIR/icon-512.png" "$icon_png_dir/linux-recorder.png"
  [ -f "$TMP_DIR/logo.svg" ] && install -m 644 "$TMP_DIR/logo.svg" "$icon_svg_dir/linux-recorder.svg"

  cat > "$app_dir/linux-recorder.desktop" <<EOF
[Desktop Entry]
Name=Linux Recorder
Comment=Professional Linux screen recorder and video editor
Exec=$bin_dir/$BIN_NAME
Icon=linux-recorder
Terminal=false
Type=Application
Categories=AudioVideo;Video;Recorder;
Keywords=screen;recorder;wayland;pipewire;x11;video;editor;
StartupWMClass=linux-recorder
StartupNotify=true
EOF

  chmod +x "$app_dir/linux-recorder.desktop"
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$app_dir" 2>/dev/null || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" 2>/dev/null || true

  echo ""
  echo "Installed $APP_NAME to $bin_dir/$BIN_NAME"
  echo "Desktop launcher registered at $app_dir/linux-recorder.desktop"
  if [[ ":$PATH:" != *":$bin_dir:"* ]]; then
    echo "Tip: Add ~/.local/bin to PATH (or launch 'Linux Recorder' directly from your Applications menu)."
  fi
}

if [ "$MODE" = "source" ]; then
  git clone --depth 1 "https://github.com/$REPO.git" "$TMP_DIR/src"
  cd "$TMP_DIR/src"
  ./scripts/install-deps.sh
  npm ci
  npm run build
  npx tauri build --bundles deb
  DEB_FILE="$(find src-tauri/target/release/bundle/deb -name '*.deb' | head -n 1)"
  sudo apt-get install -y "$DEB_FILE"
  echo "$APP_NAME installed from source!"
  exit 0
fi

# Query latest GitHub Release assets
API_URL="https://api.github.com/repos/$REPO/releases/latest"
RELEASE_JSON="$(curl -fsSL "$API_URL" || true)"

DEB_URL="$(printf '%s' "$RELEASE_JSON" | grep -oE 'https://[^"]+\.deb' | head -n 1 || true)"
TAR_URL="$(printf '%s' "$RELEASE_JSON" | grep -oE 'https://[^"]+linux-x86_64\.tar\.gz' | head -n 1 || true)"

if [ "$MODE" = "auto" ]; then
  if [[ "$DISTRO_ID" =~ ^(ubuntu|debian|pop|linuxmint|elementary)$ || "$DISTRO_LIKE" == *debian* ]] && [ -n "$DEB_URL" ]; then
    MODE="deb"
  elif [ -n "$TAR_URL" ]; then
    MODE="tarball"
  else
    MODE="source"
  fi
fi

if [ "$MODE" = "deb" ]; then
  if [ -z "$DEB_URL" ]; then
    echo "No .deb asset found in latest release; switching to tarball/source."
    MODE="tarball"
  else
    echo "Downloading Debian package..."
    curl -fL --progress-bar "$DEB_URL" -o "$TMP_DIR/linux-recorder.deb"
    echo "Installing $APP_NAME system-wide (requires sudo)..."
    sudo apt-get update -qq
    sudo apt-get install -y "$TMP_DIR/linux-recorder.deb"
    echo ""
    echo "$APP_NAME installed! Launch 'Linux Recorder' from your Applications menu or run: linux-recorder"
    exit 0
  fi
fi

if [ "$MODE" = "tarball" ] || [ "$MODE" = "user" ]; then
  if [ -z "$TAR_URL" ]; then
    echo "No release tarball found; building from source..."
    exec bash "$0" --from-source
  fi
  if [ "$MODE" != "user" ]; then
    install_runtime_deps_non_deb
  fi
  install_user_desktop_app_from_tarball "$TAR_URL"
  echo "$APP_NAME is ready! Launch it from your Applications menu."
fi

