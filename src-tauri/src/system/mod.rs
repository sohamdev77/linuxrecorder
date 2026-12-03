use crate::models::{DisplayServer, DiagnosticsReport, EncoderSupport};
use std::collections::HashSet;
use std::ffi::CString;
use std::fs;
use std::process::Command;

pub fn detect_display_server() -> DisplayServer {
    let session_type = std::env::var("XDG_SESSION_TYPE")
        .unwrap_or_default()
        .to_lowercase();
    if session_type == "wayland" || std::env::var("WAYLAND_DISPLAY").is_ok() {
        DisplayServer::Wayland
    } else if session_type == "x11" || std::env::var("DISPLAY").is_ok() {
        DisplayServer::X11
    } else {
        DisplayServer::Unknown
    }
}

pub fn read_distro() -> String {
    if let Ok(content) = fs::read_to_string("/etc/os-release") {
        for line in content.lines() {
            if let Some(rest) = line.strip_prefix("PRETTY_NAME=") {
                return rest.trim_matches('"').to_string();
            }
        }
    }
    "Linux (Unknown Distribution)".to_string()
}

pub fn read_kernel() -> String {
    if let Ok(k) = fs::read_to_string("/proc/sys/kernel/osrelease") {
        return k.trim().to_string();
    }
    Command::new("uname")
        .arg("-r")
        .output()
        .ok()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Unknown".to_string())
}

pub fn read_desktop_env() -> String {
    std::env::var("XDG_CURRENT_DESKTOP")
        .or_else(|_| std::env::var("DESKTOP_SESSION"))
        .unwrap_or_else(|_| "Unknown".to_string())
}

pub fn check_pipewire() -> (bool, Option<String>) {
    if let Ok(out) = Command::new("pw-cli").args(["info", "0"]).output() {
        if out.status.success() {
            let text = String::from_utf8_lossy(&out.stdout);
            let mut version = None;
            for line in text.lines() {
                let trimmed = line.trim();
                if let Some(rest) = trimmed.strip_prefix("core.version =") {
                    version = Some(rest.trim().trim_matches('"').to_string());
                } else if trimmed.contains("library.version") {
                    if let Some((_, val)) = trimmed.split_once('=') {
                        version = Some(val.trim().trim_matches('"').to_string());
                    }
                }
            }
            if version.is_none() {
                if let Ok(v) = Command::new("pw-cli").arg("--version").output() {
                    let s = String::from_utf8_lossy(&v.stdout);
                    if let Some(line) = s.lines().find(|l| l.contains("libpipewire")) {
                        version = Some(line.trim().to_string());
                    }
                }
            }
            return (true, version);
        }
    }
    (false, None)
}

pub fn check_ffmpeg(ffmpeg_path: &str) -> (bool, Option<String>) {
    match Command::new(ffmpeg_path).arg("-version").output() {
        Ok(out) if out.status.success() => {
            let s = String::from_utf8_lossy(&out.stdout);
            let first = s.lines().next().map(|l| l.trim().to_string());
            (true, first)
        }
        _ => (false, None),
    }
}

pub fn check_ffprobe(ffprobe_path: &str) -> bool {
    Command::new(ffprobe_path)
        .arg("-version")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn check_gstreamer_pipewire() -> bool {
    Command::new("gst-inspect-1.0")
        .arg("pipewiresrc")
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn check_pulse_available(ffmpeg_path: &str) -> bool {
    Command::new(ffmpeg_path)
        .args(["-hide_banner", "-sources", "pulse"])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

pub fn find_vaapi_render_node() -> Option<String> {
    if let Ok(entries) = fs::read_dir("/dev/dri") {
        let mut nodes: Vec<String> = entries
            .filter_map(|e| e.ok())
            .filter_map(|e| {
                let name = e.file_name().to_string_lossy().to_string();
                if name.starts_with("renderD") {
                    Some(format!("/dev/dri/{name}"))
                } else {
                    None
                }
            })
            .collect();
        nodes.sort();
        return nodes.into_iter().next();
    }
    None
}

fn listed_encoders(ffmpeg_path: &str) -> HashSet<String> {
    let mut set = HashSet::new();
    if let Ok(out) = Command::new(ffmpeg_path)
        .args(["-hide_banner", "-encoders"])
        .output()
    {
        let txt = String::from_utf8_lossy(&out.stdout);
        for line in txt.lines() {
            let trimmed = line.trim();
            if trimmed.starts_with('V') || trimmed.starts_with('A') {
                let parts: Vec<&str> = trimmed.split_whitespace().collect();
                if parts.len() >= 2 {
                    set.insert(parts[1].to_string());
                }
            }
        }
    }
    set
}

fn probe_hw_encoder(ffmpeg_path: &str, encoder: &str, backend: &str) -> (bool, String) {
    let mut args: Vec<String> = vec!["-hide_banner".into(), "-loglevel".into(), "error".into()];

    if backend == "vaapi" {
        let Some(node) = find_vaapi_render_node() else {
            return (false, "No /dev/dri/renderD* device found".into());
        };
        args.extend([
            "-vaapi_device".into(),
            node,
            "-f".into(),
            "lavfi".into(),
            "-i".into(),
            "color=c=black:s=256x256:d=0.1".into(),
            "-vf".into(),
            "format=nv12,hwupload".into(),
        ]);
    } else if backend == "qsv" {
        args.extend([
            "-init_hw_device".into(),
            "qsv=hw".into(),
            "-f".into(),
            "lavfi".into(),
            "-i".into(),
            "color=c=black:s=256x256:d=0.1".into(),
        ]);
    } else {
        args.extend([
            "-f".into(),
            "lavfi".into(),
            "-i".into(),
            "color=c=black:s=256x256:d=0.1".into(),
        ]);
    }

    args.extend([
        "-frames:v".into(),
        "1".into(),
        "-c:v".into(),
        encoder.into(),
        "-f".into(),
        "null".into(),
        "-".into(),
    ]);

    match Command::new(ffmpeg_path).args(&args).output() {
        Ok(out) if out.status.success() => (true, "Hardware device initialized cleanly".into()),
        Ok(out) => {
            let err = String::from_utf8_lossy(&out.stderr);
            let summary = err
                .lines()
                .last()
                .unwrap_or("Initialization failed")
                .trim()
                .to_string();
            (false, summary)
        }
        Err(e) => (false, e.to_string()),
    }
}

pub fn probe_encoders(ffmpeg_path: &str) -> Vec<EncoderSupport> {
    let available = listed_encoders(ffmpeg_path);
    let candidates = [
        ("libx264", "H.264", false, "software"),
        ("h264_nvenc", "H.264", true, "nvenc"),
        ("h264_vaapi", "H.264", true, "vaapi"),
        ("h264_qsv", "H.264", true, "qsv"),
        ("libx265", "H.265 / HEVC", false, "software"),
        ("hevc_nvenc", "H.265 / HEVC", true, "nvenc"),
        ("hevc_vaapi", "H.265 / HEVC", true, "vaapi"),
        ("hevc_qsv", "H.265 / HEVC", true, "qsv"),
        ("libsvtav1", "AV1", false, "software"),
        ("libaom-av1", "AV1", false, "software"),
        ("av1_nvenc", "AV1", true, "nvenc"),
        ("av1_vaapi", "AV1", true, "vaapi"),
        ("libvpx-vp9", "VP9", false, "software"),
        ("vp9_vaapi", "VP9", true, "vaapi"),
        ("libvpx", "VP8", false, "software"),
        ("vp8_vaapi", "VP8", true, "vaapi"),
    ];

    let mut results = Vec::new();
    for (name, codec, hw, backend) in candidates {
        if !available.contains(name) {
            continue;
        }
        let (verified, note) = if hw {
            probe_hw_encoder(ffmpeg_path, name, backend)
        } else {
            (true, "Software encoder available".to_string())
        };
        results.push(EncoderSupport {
            name: name.to_string(),
            codec: codec.to_string(),
            hardware: hw,
            backend: backend.to_string(),
            verified,
            note,
        });
    }
    results
}

pub fn check_storage(path: &str) -> (u64, u64) {
    let target = if std::path::Path::new(path).exists() {
        path.to_string()
    } else {
        dirs::home_dir()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| "/".to_string())
    };
    if let Ok(c_path) = CString::new(target) {
        unsafe {
            let mut stat: libc::statvfs = std::mem::zeroed();
            if libc::statvfs(c_path.as_ptr(), &mut stat) == 0 {
                let free = stat.f_bavail * stat.f_frsize;
                let total = stat.f_blocks * stat.f_frsize;
                return (free, total);
            }
        }
    }
    (0, 0)
}

pub async fn check_portals() -> (bool, u32, u32, bool) {
    let Ok(conn) = zbus::Connection::session().await else {
        return (false, 0, 0, false);
    };
    let Ok(proxy) = zbus::Proxy::new(
        &conn,
        "org.freedesktop.portal.Desktop",
        "/org/freedesktop/portal/desktop",
        "org.freedesktop.portal.ScreenCast",
    )
    .await
    else {
        return (false, 0, 0, false);
    };

    let cursor_modes: u32 = proxy.get_property("AvailableCursorModes").await.unwrap_or(0);
    let source_types: u32 = proxy.get_property("AvailableSourceTypes").await.unwrap_or(0);
    let screencast_ok = cursor_modes > 0 || source_types > 0;

    let screenshot_ok = match zbus::Proxy::new(
        &conn,
        "org.freedesktop.portal.Desktop",
        "/org/freedesktop/portal/desktop",
        "org.freedesktop.portal.Screenshot",
    )
    .await
    {
        Ok(sp) => sp.get_property::<u32>("version").await.is_ok(),
        Err(_) => false,
    };

    (screencast_ok, cursor_modes, source_types, screenshot_ok)
}

pub async fn collect_diagnostics(
    ffmpeg_path: &str,
    ffprobe_path: &str,
    storage_dir: &str,
) -> DiagnosticsReport {
    let distro = read_distro();
    let kernel = read_kernel();
    let desktop_env = read_desktop_env();
    let display_server = detect_display_server();
    let (pipewire_running, pipewire_version) = check_pipewire();
    let (ffmpeg_installed, ffmpeg_version) = check_ffmpeg(ffmpeg_path);
    let ffprobe_installed = check_ffprobe(ffprobe_path);
    let gstreamer_pipewire = check_gstreamer_pipewire();
    let pulse_available = if ffmpeg_installed {
        check_pulse_available(ffmpeg_path)
    } else {
        false
    };
    let (portal_screencast_available, portal_cursor_modes, portal_source_types, portal_screenshot_available) =
        check_portals().await;
    let encoders = if ffmpeg_installed {
        probe_encoders(ffmpeg_path)
    } else {
        Vec::new()
    };
    let (storage_free_bytes, storage_total_bytes) = check_storage(storage_dir);

    let mut capabilities_notes = Vec::new();
    let mut warnings = Vec::new();

    match display_server {
        DisplayServer::Wayland => {
            capabilities_notes.push(
                "Wayland session detected: screen & window capture uses XDG Desktop Portal + PipeWire."
                    .into(),
            );
            capabilities_notes.push(
                "Wayland compositor security prevents silent window enumeration outside the portal picker; select Monitor or Window in the portal dialog (persisted via restore token)."
                    .into(),
            );
            if (portal_cursor_modes & 1) != 0 {
                capabilities_notes
                    .push("Portal supports Hidden cursor mode (cursor excluded from video).".into());
            }
            if !gstreamer_pipewire {
                warnings.push(
                    "GStreamer pipewiresrc plugin not found. Install gstreamer1.0-pipewire for Wayland PipeWire capture."
                        .into(),
                );
            }
            if !portal_screencast_available {
                warnings.push(
                    "org.freedesktop.portal.ScreenCast unavailable. Ensure xdg-desktop-portal and your DE portal backend are running."
                        .into(),
                );
            }
        }
        DisplayServer::X11 => {
            capabilities_notes.push(
                "X11 session detected: full display, individual window (-window_id), and region capture via x11grab."
                    .into(),
            );
            capabilities_notes.push(
                "X11 supports real-time cursor position & click-highlight overlays and direct window listing."
                    .into(),
            );
        }
        DisplayServer::Unknown => {
            warnings.push(
                "Unable to determine display server (neither WAYLAND_DISPLAY nor DISPLAY is set)."
                    .into(),
            );
        }
    }

    if !ffmpeg_installed {
        warnings.push("FFmpeg executable not found. Recording and editing require FFmpeg.".into());
    }
    if !ffprobe_installed {
        warnings.push("FFprobe not found. Media inspection and editor waveforms require FFprobe.".into());
    }
    if !pipewire_running && !pulse_available {
        warnings.push("Neither PipeWire nor PulseAudio audio server responded.".into());
    }
    if storage_free_bytes > 0 && storage_free_bytes < 2 * 1024 * 1024 * 1024 {
        warnings.push("Low disk space (< 2 GB free) in recording output directory.".into());
    }

    DiagnosticsReport {
        distro,
        kernel,
        desktop_env,
        display_server,
        pipewire_running,
        pipewire_version,
        pulse_available,
        gstreamer_pipewire,
        ffmpeg_installed,
        ffmpeg_version,
        ffprobe_installed,
        portal_screencast_available,
        portal_cursor_modes,
        portal_source_types,
        portal_screenshot_available,
        encoders,
        storage_path: storage_dir.to_string(),
        storage_free_bytes,
        storage_total_bytes,
        capabilities_notes,
        warnings,
    }
}

