use crate::models::*;
use crate::system::detect_display_server;
use anyhow::{anyhow, Result};
use ashpd::desktop::{
    screencast::{CursorMode, Screencast, SelectSourcesOptions, SourceType},
    screenshot::Screenshot,
    PersistMode, Session,
};
use futures_util::{SinkExt, StreamExt};
use std::collections::HashMap;
use std::fs;
use std::net::SocketAddr;
use std::os::fd::OwnedFd;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, Mutex};
use tokio_tungstenite::{accept_async, tungstenite::Message};
use x11rb::connection::Connection;
use x11rb::protocol::randr::ConnectionExt as RandrExt;
use x11rb::protocol::xproto::ConnectionExt as XprotoExt;

pub struct ActivePortalCapture {
    pub _session: Session<Screencast>,
    pub fd: OwnedFd,
    pub node_id: u32,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub restore_token: Option<String>,
}

pub async fn open_wayland_screencast_session(
    mode: &CaptureMode,
    show_cursor: bool,
    restore_token: Option<&str>,
) -> Result<ActivePortalCapture> {
    let proxy = Screencast::new()
        .await
        .map_err(|e| anyhow!("Failed to connect to XDG ScreenCast portal: {e}"))?;
    let session = proxy
        .create_session(Default::default())
        .await
        .map_err(|e| anyhow!("Failed to create ScreenCast portal session: {e}"))?;

    let source_types = match mode {
        CaptureMode::Window | CaptureMode::BrowserWindow => SourceType::WINDOW,
        CaptureMode::Fullscreen | CaptureMode::Region => SourceType::MONITOR,
        CaptureMode::BrowserTab => SourceType::WINDOW,
    };

    let cursor_mode = if show_cursor {
        CursorMode::EMBEDDED
    } else {
        CursorMode::HIDDEN
    };

    let mut opts = SelectSourcesOptions::default()
        .set_cursor_mode(cursor_mode)
        .set_sources(source_types)
        .set_multiple(false)
        .set_persist_mode(PersistMode::ExplicitlyRevoked);

    if let Some(tok) = restore_token.filter(|t| !t.is_empty()) {
        opts = opts.set_restore_token(tok);
    }

    proxy
        .select_sources(&session, opts)
        .await
        .map_err(|e| anyhow!("ScreenCast SelectSources failed: {e}"))?;

    let response = proxy
        .start(&session, None, Default::default())
        .await
        .map_err(|e| anyhow!("ScreenCast portal dialog cancelled or failed: {e}"))?
        .response()
        .map_err(|e| anyhow!("ScreenCast permission denied or cancelled by user: {e}"))?;

    let stream = response
        .streams()
        .first()
        .ok_or_else(|| anyhow!("Portal returned zero video streams"))?;

    let node_id = stream.pipe_wire_node_id();
    let (w, h) = stream
        .size()
        .map(|(sw, sh)| (Some(sw.max(1) as u32), Some(sh.max(1) as u32)))
        .unwrap_or((None, None));
    let new_token = response.restore_token().map(|s| s.to_string());

    let fd = proxy
        .open_pipe_wire_remote(&session, Default::default())
        .await
        .map_err(|e| anyhow!("Failed to open PipeWire remote fd: {e}"))?;

    Ok(ActivePortalCapture {
        _session: session,
        fd,
        node_id,
        width: w,
        height: h,
        restore_token: new_token,
    })
}

pub fn list_monitors() -> Vec<MonitorInfo> {
    // Try x11rb RandR first (works on X11 and XWayland)
    if let Ok((conn, screen_num)) = x11rb::connect(None) {
        let root = conn.setup().roots[screen_num].root;
        if let Ok(cookie) = conn.randr_get_monitors(root, true) {
            if let Ok(reply) = cookie.reply() {
                let mut monitors = Vec::new();
                for (idx, m) in reply.monitors.iter().enumerate() {
                    let name = conn
                        .get_atom_name(m.name)
                        .ok()
                        .and_then(|c| c.reply().ok())
                        .map(|r| String::from_utf8_lossy(&r.name).to_string())
                        .unwrap_or_else(|| format!("Monitor-{}", idx + 1));
                    monitors.push(MonitorInfo {
                        id: name.clone(),
                        name,
                        x: m.x as i32,
                        y: m.y as i32,
                        width: m.width as u32,
                        height: m.height as u32,
                        refresh_hz: 60.0,
                        is_primary: m.primary,
                    });
                }
                if !monitors.is_empty() {
                    return monitors;
                }
            }
        }
    }

    // Fallback: parse xrandr --query
    if let Ok(out) = Command::new("xrandr").arg("--query").output() {
        if out.status.success() {
            let txt = String::from_utf8_lossy(&out.stdout);
            let mut monitors = Vec::new();
            for line in txt.lines() {
                if line.contains(" connected") {
                    let parts: Vec<&str> = line.split_whitespace().collect();
                    if let Some(name) = parts.first() {
                        let is_primary = parts.iter().any(|p| *p == "primary");
                        for p in &parts {
                            if let Some((wh, xy)) = p.split_once('+') {
                                if let Some((w, h)) = wh.split_once('x') {
                                    if let (Ok(w), Ok(h)) = (w.parse::<u32>(), h.parse::<u32>()) {
                                        let mut coords = xy.split('+');
                                        let x = coords
                                            .next()
                                            .and_then(|s| s.parse::<i32>().ok())
                                            .unwrap_or(0);
                                        let y = coords
                                            .next()
                                            .and_then(|s| s.parse::<i32>().ok())
                                            .unwrap_or(0);
                                        monitors.push(MonitorInfo {
                                            id: name.to_string(),
                                            name: name.to_string(),
                                            x,
                                            y,
                                            width: w,
                                            height: h,
                                            refresh_hz: 60.0,
                                            is_primary,
                                        });
                                        break;
                                    }
                                }
                            }
                        }
                    }
                }
            }
            if !monitors.is_empty() {
                return monitors;
            }
        }
    }

    vec![MonitorInfo {
        id: "default".into(),
        name: "Primary Display".into(),
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
        refresh_hz: 60.0,
        is_primary: true,
    }]
}

pub fn list_cameras(ffmpeg_path: &str) -> Vec<CameraDeviceInfo> {
    let mut cameras = Vec::new();
    let Ok(entries) = fs::read_dir("/sys/class/video4linux") else {
        return cameras;
    };
    let mut dev_dirs: Vec<_> = entries.filter_map(|e| e.ok()).collect();
    dev_dirs.sort_by_key(|e| e.file_name());

    for entry in dev_dirs {
        let dir_name = entry.file_name().to_string_lossy().to_string();
        if !dir_name.starts_with("video") {
            continue;
        }
        let sys_path = entry.path();
        let index = fs::read_to_string(sys_path.join("index"))
            .unwrap_or_default()
            .trim()
            .parse::<u32>()
            .unwrap_or(0);
        if index != 0 {
            continue;
        }
        let dev_path = format!("/dev/{dir_name}");
        if !Path::new(&dev_path).exists() {
            continue;
        }
        let name = fs::read_to_string(sys_path.join("name"))
            .unwrap_or_else(|_| dir_name.clone())
            .trim()
            .to_string();

        // Probe real V4L2 capture formats via ffmpeg
        let probe = Command::new(ffmpeg_path)
            .args(["-hide_banner", "-f", "v4l2", "-list_formats", "all", "-i", &dev_path])
            .output();

        let mut max_res = "1280x720".to_string();
        let mut capture_capable = false;
        if let Ok(out) = probe {
            let txt = String::from_utf8_lossy(&out.stderr);
            for line in txt.lines() {
                if line.contains("Raw") || line.contains("Compressed") {
                    capture_capable = true;
                    if line.contains("1920x1080") {
                        max_res = "1920x1080".to_string();
                    } else if line.contains("1280x720") {
                        max_res = "1280x720".to_string();
                    }
                }
            }
        }
        if capture_capable {
            cameras.push(CameraDeviceInfo {
                id: dev_path.clone(),
                path: dev_path,
                name,
                max_resolution: max_res,
            });
        }
    }

    cameras
}

fn is_browser_class(cls: &str, title: &str) -> bool {
    let lc = cls.to_lowercase();
    let lt = title.to_lowercase();
    lc.contains("chrome")
        || lc.contains("chromium")
        || lc.contains("firefox")
        || lc.contains("brave")
        || lc.contains("edge")
        || lc.contains("vivaldi")
        || lc.contains("opera")
        || lt.contains("google chrome")
        || lt.contains("mozilla firefox")
}

pub fn list_windows() -> Vec<WindowInfo> {
    let mut windows = Vec::new();
    let Ok((conn, screen_num)) = x11rb::connect(None) else {
        return windows;
    };
    let root = conn.setup().roots[screen_num].root;

    let Ok(atom_client_list) = conn.intern_atom(false, b"_NET_CLIENT_LIST") else {
        return windows;
    };
    let Ok(atom_wm_name) = conn.intern_atom(false, b"_NET_WM_NAME") else {
        return windows;
    };
    let Ok(atom_wm_pid) = conn.intern_atom(false, b"_NET_WM_PID") else {
        return windows;
    };
    let Ok(atom_utf8) = conn.intern_atom(false, b"UTF8_STRING") else {
        return windows;
    };

    let Ok(cl_atom) = atom_client_list.reply() else {
        return windows;
    };
    let Ok(name_atom) = atom_wm_name.reply() else {
        return windows;
    };
    let Ok(pid_atom) = atom_wm_pid.reply() else {
        return windows;
    };
    let Ok(utf8_atom) = atom_utf8.reply() else {
        return windows;
    };

    let Ok(prop) = conn
        .get_property(false, root, cl_atom.atom, x11rb::protocol::xproto::AtomEnum::WINDOW, 0, 1024)
    else {
        return windows;
    };
    let Ok(prop_reply) = prop.reply() else {
        return windows;
    };
    let Some(win_ids) = prop_reply.value32() else {
        return windows;
    };

    let my_pid = std::process::id();

    for win in win_ids {
        let title = conn
            .get_property(false, win, name_atom.atom, utf8_atom.atom, 0, 1024)
            .ok()
            .and_then(|c| c.reply().ok())
            .map(|r| String::from_utf8_lossy(&r.value).to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| {
                conn.get_property(
                    false,
                    win,
                    x11rb::protocol::xproto::AtomEnum::WM_NAME,
                    x11rb::protocol::xproto::AtomEnum::STRING,
                    0,
                    1024,
                )
                .ok()
                .and_then(|c| c.reply().ok())
                .map(|r| String::from_utf8_lossy(&r.value).to_string())
            })
            .unwrap_or_default();

        if title.is_empty() || title == "Linux Recorder" || title == "Linux Recorder Controller" {
            continue;
        }

        let app_class = conn
            .get_property(
                false,
                win,
                x11rb::protocol::xproto::AtomEnum::WM_CLASS,
                x11rb::protocol::xproto::AtomEnum::STRING,
                0,
                512,
            )
            .ok()
            .and_then(|c| c.reply().ok())
            .map(|r| {
                r.value
                    .split(|&b| b == 0)
                    .filter(|s| !s.is_empty())
                    .last()
                    .map(|s| String::from_utf8_lossy(s).to_string())
                    .unwrap_or_default()
            })
            .unwrap_or_default();

        let pid = conn
            .get_property(
                false,
                win,
                pid_atom.atom,
                x11rb::protocol::xproto::AtomEnum::CARDINAL,
                0,
                1,
            )
            .ok()
            .and_then(|c| c.reply().ok())
            .and_then(|r| r.value32().and_then(|mut it| it.next()));

        if pid == Some(my_pid) {
            continue;
        }

        let geom = conn.get_geometry(win).ok().and_then(|c| c.reply().ok());
        let coords = conn
            .translate_coordinates(win, root, 0, 0)
            .ok()
            .and_then(|c| c.reply().ok());

        let (x, y, width, height) = match (geom, coords) {
            (Some(g), Some(c)) => (
                c.dst_x as i32,
                c.dst_y as i32,
                g.width as u32,
                g.height as u32,
            ),
            (Some(g), None) => (g.x as i32, g.y as i32, g.width as u32, g.height as u32),
            _ => (0, 0, 0, 0),
        };

        if width < 32 || height < 32 {
            continue;
        }

        let is_browser = is_browser_class(&app_class, &title);
        windows.push(WindowInfo {
            id: format!("0x{:x}", win),
            title,
            app_class,
            pid,
            x,
            y,
            width,
            height,
            is_browser,
        });
    }

    windows
}

pub fn query_x11_pointer() -> Option<(i32, i32, bool)> {
    let (conn, screen_num) = x11rb::connect(None).ok()?;
    let root = conn.setup().roots[screen_num].root;
    let reply = conn.query_pointer(root).ok()?.reply().ok()?;
    let pressed = reply.mask.contains(x11rb::protocol::xproto::KeyButMask::BUTTON1)
        || reply.mask.contains(x11rb::protocol::xproto::KeyButMask::BUTTON3);
    Some((reply.root_x as i32, reply.root_y as i32, pressed))
}

pub async fn take_screenshot(
    ffmpeg_path: &str,
    mode: CaptureMode,
    monitor_name: Option<String>,
    window_id: Option<String>,
    region: Option<RegionRect>,
    format: String,
    output_dir: &str,
    copy_to_clipboard: bool,
) -> Result<ScreenshotEntry> {
    fs::create_dir_all(output_dir)?;
    let ext = match format.to_lowercase().as_str() {
        "jpg" | "jpeg" => "jpg",
        "webp" => "webp",
        _ => "png",
    };
    let ts = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
    let filename = format!("Screenshot_{ts}.{ext}");
    let out_path = Path::new(output_dir).join(&filename);
    let out_str = out_path.to_string_lossy().to_string();

    let display_server = detect_display_server();
    let temp_png = Path::new(output_dir).join(format!(".tmp_{ts}.png"));
    let temp_png_str = temp_png.to_string_lossy().to_string();

    let mut captured_raw_png = false;

    if display_server == DisplayServer::Wayland {
        // Use XDG Desktop Portal Screenshot
        let interactive = matches!(mode, CaptureMode::Window | CaptureMode::BrowserWindow)
            || (matches!(mode, CaptureMode::Region) && region.is_none());

        let resp = Screenshot::request()
            .interactive(interactive)
            .modal(true)
            .send()
            .await
            .map_err(|e| anyhow!("Screenshot portal request failed: {e}"))?
            .response()
            .map_err(|e| anyhow!("Screenshot cancelled or denied: {e}"))?;

        let uri = resp.uri().as_str();
        let src_path = uri
            .strip_prefix("file://")
            .ok_or_else(|| anyhow!("Unexpected screenshot portal URI: {uri}"))?;
        let decoded = urlencoding::decode(src_path)
            .map(|c| c.into_owned())
            .unwrap_or_else(|_| src_path.to_string());

        if let (CaptureMode::Region, Some(rect)) = (&mode, &region) {
            let crop = format!(
                "crop={}:{}:{}:{}",
                rect.width.max(2),
                rect.height.max(2),
                rect.x.max(0),
                rect.y.max(0)
            );
            let out = Command::new(ffmpeg_path)
                .args([
                    "-y",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-i",
                    &decoded,
                    "-vf",
                    &crop,
                    &temp_png_str,
                ])
                .output()?;
            if !out.status.success() {
                return Err(anyhow!(
                    "Failed to crop region screenshot: {}",
                    String::from_utf8_lossy(&out.stderr)
                ));
            }
            let _ = fs::remove_file(&decoded);
            captured_raw_png = true;
        } else {
            fs::copy(&decoded, &temp_png)?;
            let _ = fs::remove_file(&decoded);
            captured_raw_png = true;
        }
    }

    if !captured_raw_png {
        // X11 capture via ffmpeg x11grab
        let display = std::env::var("DISPLAY").unwrap_or_else(|_| ":0".to_string());
        let mut args = vec![
            "-y".to_string(),
            "-hide_banner".to_string(),
            "-loglevel".to_string(),
            "error".to_string(),
            "-f".to_string(),
            "x11grab".to_string(),
        ];

        match mode {
            CaptureMode::Window | CaptureMode::BrowserWindow => {
                if let Some(wid) = window_id {
                    args.extend(["-window_id".into(), wid, "-i".into(), display]);
                } else {
                    args.extend(["-i".into(), display]);
                }
            }
            CaptureMode::Region => {
                let r = region.ok_or_else(|| anyhow!("Region coordinates required"))?;
                args.extend([
                    "-video_size".into(),
                    format!("{}x{}", r.width.max(2), r.height.max(2)),
                    "-i".into(),
                    format!("{display}+{},{}", r.x.max(0), r.y.max(0)),
                ]);
            }
            _ => {
                let monitors = list_monitors();
                let mon = monitor_name
                    .as_deref()
                    .and_then(|n| monitors.iter().find(|m| m.name == n))
                    .or_else(|| monitors.iter().find(|m| m.is_primary))
                    .or_else(|| monitors.first());
                if let Some(m) = mon {
                    args.extend([
                        "-video_size".into(),
                        format!("{}x{}", m.width, m.height),
                        "-i".into(),
                        format!("{display}+{},{}", m.x, m.y),
                    ]);
                } else {
                    args.extend(["-i".into(), display]);
                }
            }
        }

        args.extend(["-frames:v".into(), "1".into(), temp_png_str.clone()]);
        let out = Command::new(ffmpeg_path).args(&args).output()?;
        if !out.status.success() {
            return Err(anyhow!(
                "X11 screenshot failed: {}",
                String::from_utf8_lossy(&out.stderr)
            ));
        }
    }

    // Convert to target format
    if ext == "png" {
        fs::rename(&temp_png, &out_path)?;
    } else {
        let conv = Command::new(ffmpeg_path)
            .args([
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                &temp_png_str,
                &out_str,
            ])
            .output()?;
        if !conv.status.success() {
            let _ = fs::remove_file(&temp_png);
            return Err(anyhow!(
                "Screenshot format conversion failed: {}",
                String::from_utf8_lossy(&conv.stderr)
            ));
        }
        if !copy_to_clipboard {
            let _ = fs::remove_file(&temp_png);
        }
    }

    if copy_to_clipboard {
        let png_for_clip = if ext == "png" { &out_str } else { &temp_png_str };
        if display_server == DisplayServer::Wayland {
            if let Ok(bytes) = fs::read(png_for_clip) {
                if let Ok(mut child) = Command::new("wl-copy")
                    .args(["--type", "image/png"])
                    .stdin(std::process::Stdio::piped())
                    .spawn()
                {
                    if let Some(mut stdin) = child.stdin.take() {
                        use std::io::Write;
                        let _ = stdin.write_all(&bytes);
                    }
                    let _ = child.wait();
                }
            }
        } else {
            let _ = Command::new("xclip")
                .args(["-selection", "clipboard", "-t", "image/png", "-i", png_for_clip])
                .output();
        }
        if ext != "png" {
            let _ = fs::remove_file(&temp_png);
        }
    }

    let meta = fs::metadata(&out_path)?;
    // Probe width/height quickly via ffprobe or fallback
    let (width, height) = crate::encoding::probe_media("ffprobe", &out_str, None)
        .map(|m| (m.width, m.height))
        .unwrap_or((0, 0));

    Ok(ScreenshotEntry {
        path: out_str,
        filename,
        format: ext.to_string(),
        width,
        height,
        size_bytes: meta.len(),
        created_at: chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
    })
}

// --- Browser Tab Capture WebSocket Hub ---

pub struct BrowserTabHub {
    pub ws_port: u16,
    pub status: Arc<Mutex<BrowserExtensionStatus>>,
    cmd_tx: Arc<Mutex<Option<mpsc::UnboundedSender<String>>>>,
    stream_file: Arc<Mutex<Option<fs::File>>>,
    stream_path: Arc<Mutex<Option<String>>>,
}

impl BrowserTabHub {
    pub fn start(app: AppHandle) -> Arc<Self> {
        let port = 47821u16;
        let hub = Arc::new(Self {
            ws_port: port,
            status: Arc::new(Mutex::new(BrowserExtensionStatus {
                connected: false,
                ws_port: port,
                active_tab_title: None,
                active_tab_url: None,
                streaming: false,
                bytes_received: 0,
            })),
            cmd_tx: Arc::new(Mutex::new(None)),
            stream_file: Arc::new(Mutex::new(None)),
            stream_path: Arc::new(Mutex::new(None)),
        });

        let hub_clone = hub.clone();
        tauri::async_runtime::spawn(async move {
            let addr: SocketAddr = ([127, 0, 0, 1], port).into();
            let Ok(listener) = TcpListener::bind(addr).await else {
                return;
            };
            while let Ok((stream, _)) = listener.accept().await {
                let h = hub_clone.clone();
                let app_c = app.clone();
                tauri::async_runtime::spawn(async move {
                    handle_ws_connection(stream, h, app_c).await;
                });
            }
        });

        hub
    }

    pub async fn begin_tab_stream(&self, target_webm_path: &str) -> Result<()> {
        let st = self.status.lock().await;
        if !st.connected {
            return Err(anyhow!(
                "Browser Extension not connected on ws://127.0.0.1:{}. Load the 'browser-extension/' unpacked extension in Chrome/Chromium and click 'Connect Tab' on the tab you want to record.",
                self.ws_port
            ));
        }
        drop(st);

        let file = fs::File::create(target_webm_path)?;
        *self.stream_file.lock().await = Some(file);
        *self.stream_path.lock().await = Some(target_webm_path.to_string());
        {
            let mut st = self.status.lock().await;
            st.streaming = true;
            st.bytes_received = 0;
        }

        let guard = self.cmd_tx.lock().await;
        if let Some(tx) = guard.as_ref() {
            tx.send(r#"{"type":"start_capture"}"#.to_string())
                .map_err(|e| anyhow!("Failed to send start_capture to extension: {e}"))?;
        } else {
            return Err(anyhow!("Extension command channel unavailable"));
        }
        Ok(())
    }

    pub async fn stop_tab_stream(&self) -> Option<String> {
        if let Some(tx) = self.cmd_tx.lock().await.as_ref() {
            let _ = tx.send(r#"{"type":"stop_capture"}"#.to_string());
        }
        tokio::time::sleep(std::time::Duration::from_millis(450)).await;
        *self.stream_file.lock().await = None;
        let path = self.stream_path.lock().await.take();
        let mut st = self.status.lock().await;
        st.streaming = false;
        path
    }
}

async fn handle_ws_connection(stream: TcpStream, hub: Arc<BrowserTabHub>, app: AppHandle) {
    let Ok(ws) = accept_async(stream).await else {
        return;
    };
    let (mut write, mut read) = ws.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    *hub.cmd_tx.lock().await = Some(tx);

    {
        let mut st = hub.status.lock().await;
        st.connected = true;
        let _ = app.emit("browser-extension-status", st.clone());
    }

    let write_task = tauri::async_runtime::spawn(async move {
        while let Some(msg) = rx.recv().await {
            if write.send(Message::Text(msg.into())).await.is_err() {
                break;
            }
        }
    });

    while let Some(Ok(msg)) = read.next().await {
        match msg {
            Message::Text(txt) => {
                if let Ok(val) = serde_json::from_str::<HashMap<String, serde_json::Value>>(&txt) {
                    let msg_type = val.get("type").and_then(|v| v.as_str()).unwrap_or("");
                    if msg_type == "hello" || msg_type == "tab_selected" {
                        let mut st = hub.status.lock().await;
                        st.connected = true;
                        st.active_tab_title = val
                            .get("tabTitle")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        st.active_tab_url = val
                            .get("tabUrl")
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string());
                        let _ = app.emit("browser-extension-status", st.clone());
                    }
                }
            }
            Message::Binary(bytes) => {
                let mut f_guard = hub.stream_file.lock().await;
                if let Some(f) = f_guard.as_mut() {
                    use std::io::Write;
                    let _ = f.write_all(&bytes);
                    let _ = f.flush();
                }
                let mut st = hub.status.lock().await;
                st.bytes_received += bytes.len() as u64;
            }
            Message::Close(_) => break,
            _ => {}
        }
    }

    write_task.abort();
    *hub.cmd_tx.lock().await = None;
    let mut st = hub.status.lock().await;
    st.connected = false;
    st.streaming = false;
    st.active_tab_title = None;
    st.active_tab_url = None;
    let _ = app.emit("browser-extension-status", st.clone());
}
