use crate::audio::{list_audio_devices, verify_audio_source};
use crate::capture::{list_cameras, open_wayland_screencast_session, ActivePortalCapture, BrowserTabHub};
use crate::config::cache_dir;
use crate::encoding::{
    build_audio_codec_args, build_container_mux_args, build_encoder_args, convert_to_gif,
    generate_thumbnail, parse_resolution, probe_media, resolve_encoder_name,
};
use crate::models::*;
use crate::system::detect_display_server;
use anyhow::{anyhow, Result};
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::os::fd::AsRawFd;
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};
use tokio::sync::Mutex;

struct ActiveSegmentProcesses {
    gst_child: Option<Child>,
    ffmpeg_child: Child,
    segment_path: PathBuf,
    is_tab_stream: bool,
}

struct RecordingSession {
    id: String,
    config: RecordingConfig,
    segments: Vec<PathBuf>,
    temp_dir: PathBuf,
    final_output_path: PathBuf,
    portal: Option<ActivePortalCapture>,
    camera_path_resolved: Option<String>,
    active: Option<ActiveSegmentProcesses>,
    accumulated_ms: u64,
    segment_started_at: Option<Instant>,
    state: RecordingState,
    mic_device_resolved: Option<String>,
    sys_device_resolved: Option<String>,
    effective_audio_mode: AudioTrackMode,
    warning: Option<String>,
    error: Option<String>,
    exclusion_note: Option<String>,
}

pub struct RecordingManager {
    session: Arc<Mutex<Option<RecordingSession>>>,
    restore_token: Arc<Mutex<Option<String>>>,
    browser_hub: Arc<BrowserTabHub>,
    wake_notify: Arc<tokio::sync::Notify>,
    app: AppHandle,
}

impl RecordingManager {
    pub fn new(app: AppHandle, browser_hub: Arc<BrowserTabHub>) -> Arc<Self> {
        let mgr = Arc::new(Self {
            session: Arc::new(Mutex::new(None)),
            restore_token: Arc::new(Mutex::new(None)),
            browser_hub,
            wake_notify: Arc::new(tokio::sync::Notify::new()),
            app,
        });

        // Zero-idle-overhead watcher: sleeps completely until a recording starts,
        // then ticks at 500ms for timer & unexpected-exit monitoring.
        let mgr_clone = mgr.clone();
        tauri::async_runtime::spawn(async move {
            loop {
                mgr_clone.wake_notify.notified().await;
                loop {
                    tokio::time::sleep(Duration::from_millis(500)).await;
                    if !mgr_clone.tick().await {
                        break;
                    }
                }
            }
        });

        mgr
    }

    async fn tick(&self) -> bool {
        let mut guard = self.session.lock().await;
        let Some(sess) = guard.as_mut() else {
            return false;
        };

        if sess.state == RecordingState::Recording {
            if let Some(active) = sess.active.as_mut() {
                if !active.is_tab_stream {
                    match active.ffmpeg_child.try_wait() {
                        Ok(Some(status)) => {
                            if !status.success() {
                                let err_msg = format!(
                                    "Recording encoder exited unexpectedly (code {:?}). Check audio/video source availability.",
                                    status.code()
                                );
                                sess.state = RecordingState::Error;
                                sess.error = Some(err_msg.clone());
                                let _ = self.app.emit("recording-error", err_msg);
                            }
                        }
                        Ok(None) => {}
                        Err(e) => {
                            sess.state = RecordingState::Error;
                            sess.error = Some(e.to_string());
                        }
                    }
                }
            }
        }

        let status = build_status(sess);
        let _ = self.app.emit("recording-status", status);
        true
    }

    pub async fn get_status(&self) -> RecordingStatus {
        let guard = self.session.lock().await;
        match guard.as_ref() {
            Some(sess) => build_status(sess),
            None => RecordingStatus {
                state: RecordingState::Idle,
                session_id: None,
                elapsed_ms: 0,
                segment_count: 0,
                output_path: None,
                active_mode: None,
                mic_active: false,
                mic_muted: false,
                system_audio_active: false,
                system_muted: false,
                warning: None,
                error: None,
                controller_exclusion_note: None,
            },
        }
    }

    pub async fn start(&self, config: RecordingConfig, ffmpeg_path: &str) -> Result<RecordingStatus> {
        {
            let guard = self.session.lock().await;
            if let Some(s) = guard.as_ref() {
                if matches!(
                    s.state,
                    RecordingState::Recording | RecordingState::Paused | RecordingState::Preparing
                ) {
                    return Err(anyhow!("A recording session is already active"));
                }
            }
        }

        fs::create_dir_all(&config.output_dir)?;
        let session_id = uuid::Uuid::new_v4().to_string();
        let temp_dir = cache_dir().join("segments").join(&session_id);
        fs::create_dir_all(&temp_dir)?;

        let ts = chrono::Local::now().format("%Y-%m-%d_%H-%M-%S");
        let prefix = if config.filename_prefix.trim().is_empty() {
            "Recording"
        } else {
            config.filename_prefix.trim()
        };
        let ext = config.format.extension();
        let final_output_path = Path::new(&config.output_dir).join(format!("{prefix}_{ts}.{ext}"));

        // Resolve & validate audio sources strictly BEFORE starting video capture
        let mut warning: Option<String> = None;
        let mut effective_audio_mode = if config.format.supports_audio() {
            config.audio.mode.clone()
        } else {
            AudioTrackMode::None
        };

        if effective_audio_mode == AudioTrackMode::SeparateTracks
            && !config.format.supports_multiple_audio_tracks()
        {
            warning = Some(format!(
                "{} container does not support multiple audio tracks; falling back to mixed audio.",
                ext.to_uppercase()
            ));
            effective_audio_mode = AudioTrackMode::Mixed;
        }

        let devices = list_audio_devices(ffmpeg_path);
        let need_mic = matches!(
            effective_audio_mode,
            AudioTrackMode::MicOnly | AudioTrackMode::Mixed | AudioTrackMode::SeparateTracks
        ) && !config.audio.mic_muted;
        let need_sys = matches!(
            effective_audio_mode,
            AudioTrackMode::SystemOnly | AudioTrackMode::Mixed | AudioTrackMode::SeparateTracks
        ) && !config.audio.system_muted;

        let mic_device_resolved = if need_mic {
            let dev = config
                .audio
                .mic_device
                .clone()
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    devices
                        .iter()
                        .find(|d| d.kind == "microphone" && d.is_default)
                        .or_else(|| devices.iter().find(|d| d.kind == "microphone"))
                        .map(|d| d.id.clone())
                });
            if dev.is_none() {
                return Err(anyhow!(
                    "Microphone audio is enabled, but no microphone device was detected."
                ));
            }
            verify_audio_source(dev.as_deref())?;
            dev
        } else {
            None
        };

        let sys_device_resolved = if need_sys {
            let dev = config
                .audio
                .system_device
                .clone()
                .filter(|s| !s.is_empty())
                .or_else(|| {
                    devices
                        .iter()
                        .find(|d| d.kind == "system_monitor" && d.is_default)
                        .or_else(|| devices.iter().find(|d| d.kind == "system_monitor"))
                        .map(|d| d.id.clone())
                });
            if dev.is_none() {
                return Err(anyhow!(
                    "System audio is enabled, but no PipeWire/PulseAudio monitor source was detected."
                ));
            }
            verify_audio_source(dev.as_deref())?;
            dev
        } else {
            None
        };

        let camera_path_resolved = if config.source_kind != SourceTargetKind::OnlyScreen {
            let cams = list_cameras(ffmpeg_path);
            let cam = config
                .camera_device
                .clone()
                .filter(|s| !s.is_empty())
                .or_else(|| cams.first().map(|c| c.path.clone()));
            if cam.is_none() {
                return Err(anyhow!(
                    "Camera capture was selected, but no V4L2 camera device was detected."
                ));
            }
            cam
        } else {
            None
        };

        let display_server = detect_display_server();
        let mut portal: Option<ActivePortalCapture> = None;

        if config.source_kind != SourceTargetKind::OnlyCamera
            && config.mode != CaptureMode::BrowserTab
            && display_server == DisplayServer::Wayland
        {
            let prev_token = self.restore_token.lock().await.clone();
            let cap = open_wayland_screencast_session(
                &config.mode,
                config.cursor.show_cursor,
                prev_token.as_deref(),
            )
            .await?;
            if let Some(tok) = cap.restore_token.clone() {
                *self.restore_token.lock().await = Some(tok);
            }
            portal = Some(cap);
        }

        // Apply controller exclusion strategy BEFORE starting capture so controller never enters frame 1
        let exclusion_note = if config.source_kind == SourceTargetKind::OnlyCamera {
            None
        } else {
            self.apply_controller_exclusion(&config)
        };

        let mut sess = RecordingSession {
            id: session_id,
            config: config.clone(),
            segments: Vec::new(),
            temp_dir,
            final_output_path,
            portal,
            camera_path_resolved,
            active: None,
            accumulated_ms: 0,
            segment_started_at: None,
            state: RecordingState::Preparing,
            mic_device_resolved,
            sys_device_resolved,
            effective_audio_mode,
            warning,
            error: None,
            exclusion_note,
        };

        self.spawn_next_segment(&mut sess, ffmpeg_path).await?;
        sess.state = RecordingState::Recording;
        sess.segment_started_at = Some(Instant::now());

        let status = build_status(&sess);
        *self.session.lock().await = Some(sess);
        self.wake_notify.notify_one();
        let _ = self.app.emit("recording-status", status.clone());
        Ok(status)
    }

    async fn spawn_next_segment(
        &self,
        sess: &mut RecordingSession,
        ffmpeg_path: &str,
    ) -> Result<()> {
        let seg_idx = sess.segments.len();
        if sess.config.mode == CaptureMode::BrowserTab {
            let seg_path = sess.temp_dir.join(format!("seg_{seg_idx:03}.webm"));
            self.browser_hub
                .begin_tab_stream(&seg_path.to_string_lossy())
                .await?;
            // Dummy placeholder handle not used when is_tab_stream = true; spawn harmless sleep or handle cleanly
            let dummy = Command::new("true").spawn()?;
            sess.active = Some(ActiveSegmentProcesses {
                gst_child: None,
                ffmpeg_child: dummy,
                segment_path: seg_path,
                is_tab_stream: true,
            });
            return Ok(());
        }

        // Record intermediate segments in MKV for crash-safety and seamless concat,
        // except when WebM is targeted directly without GIF conversion.
        let seg_ext = match sess.config.format {
            OutputFormat::Webm => "webm",
            _ => "mkv",
        };
        let seg_path = sess.temp_dir.join(format!("seg_{seg_idx:03}.{seg_ext}"));
        let seg_str = seg_path.to_string_lossy().to_string();

        let target_format = if sess.config.format == OutputFormat::Gif {
            OutputFormat::Mkv
        } else {
            sess.config.format.clone()
        };

        let (encoder_name, backend) = resolve_encoder_name(
            ffmpeg_path,
            &target_format,
            &sess.config.codec,
            &sess.config.hw_accel,
        );
        let (pre_hw_args, video_enc_args, hw_vf_suffix) = build_encoder_args(
            &encoder_name,
            &backend,
            &sess.config.codec,
            &sess.config.quality,
            sess.config.crf,
            sess.config.video_bitrate_kbps,
            true,
        );

        let mut args: Vec<String> = vec!["-y".into(), "-hide_banner".into(), "-loglevel".into(), "warning".into()];
        args.extend(pre_hw_args);

        let mut gst_child: Option<Child> = None;
        let mut gst_stdout: Option<Stdio> = None;

        if sess.config.source_kind == SourceTargetKind::OnlyCamera {
            let cam_path = sess
                .camera_path_resolved
                .as_ref()
                .ok_or_else(|| anyhow!("No camera device resolved"))?;
            args.extend([
                "-use_wallclock_as_timestamps".into(),
                "1".into(),
                "-thread_queue_size".into(),
                "512".into(),
                "-f".into(),
                "v4l2".into(),
                "-framerate".into(),
                sess.config.fps.clamp(15, 60).min(30).to_string(),
                "-video_size".into(),
                "1280x720".into(),
                "-i".into(),
                cam_path.clone(),
            ]);
        } else if let Some(portal) = sess.portal.as_ref() {
            let node_id = portal.node_id;
            let raw_fd = portal.fd.as_raw_fd();
            let fps = sess.config.fps.clamp(10, 120);

            let pipeline = format!(
                "pipewiresrc fd=3 path={node_id} do-timestamp=true keepalive-time=100 ! videorate ! video/x-raw,framerate={fps}/1 ! videoconvert ! video/x-raw,format=I420 ! y4menc ! fdsink fd=1"
            );
            let mut cmd = Command::new("gst-launch-1.0");
            cmd.arg("-q");
            for token in pipeline.split_whitespace() {
                cmd.arg(token);
            }
            cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
            unsafe {
                cmd.pre_exec(move || {
                    if raw_fd != 3 {
                        if libc::dup2(raw_fd, 3) < 0 {
                            return Err(std::io::Error::last_os_error());
                        }
                    } else {
                        libc::fcntl(3, libc::F_SETFD, 0);
                    }
                    Ok(())
                });
            }
            let mut child = cmd
                .spawn()
                .map_err(|e| anyhow!("Failed to launch gst-launch-1.0 pipewiresrc: {e}"))?;
            let out = child
                .stdout
                .take()
                .ok_or_else(|| anyhow!("Missing stdout from gst-launch-1.0"))?;
            gst_stdout = Some(Stdio::from(out));
            gst_child = Some(child);

            args.extend([
                "-f".into(),
                "yuv4mpegpipe".into(),
                "-use_wallclock_as_timestamps".into(),
                "1".into(),
                "-i".into(),
                "pipe:0".into(),
            ]);
        } else {
            // X11 capture
            let display = std::env::var("DISPLAY").unwrap_or_else(|_| ":0".to_string());
            let draw_mouse = if sess.config.cursor.show_cursor { "1" } else { "0" };
            args.extend([
                "-use_wallclock_as_timestamps".into(),
                "1".into(),
                "-f".into(),
                "x11grab".into(),
                "-framerate".into(),
                sess.config.fps.clamp(10, 120).to_string(),
                "-draw_mouse".into(),
                draw_mouse.into(),
            ]);
            match sess.config.mode {
                CaptureMode::Window | CaptureMode::BrowserWindow => {
                    if let Some(wid) = sess.config.window_id.as_ref().filter(|s| !s.is_empty()) {
                        args.extend(["-window_id".into(), wid.clone(), "-i".into(), display]);
                    } else {
                        args.extend(["-i".into(), display]);
                    }
                }
                CaptureMode::Region => {
                    let r = sess
                        .config
                        .region
                        .as_ref()
                        .ok_or_else(|| anyhow!("Custom region coordinates not set"))?;
                    let w = r.width.max(16) - (r.width.max(16) % 2);
                    let h = r.height.max(16) - (r.height.max(16) % 2);
                    args.extend([
                        "-video_size".into(),
                        format!("{w}x{h}"),
                        "-i".into(),
                        format!("{display}+{},{}", r.x.max(0), r.y.max(0)),
                    ]);
                }
                _ => {
                    let monitors = crate::capture::list_monitors();
                    let mon = sess
                        .config
                        .monitor_name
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
        }

        // Optional PiP Camera input when Screen + Camera is selected
        let has_pip_cam = sess.config.source_kind == SourceTargetKind::ScreenCamera;
        if has_pip_cam {
            let cam_path = sess
                .camera_path_resolved
                .as_ref()
                .ok_or_else(|| anyhow!("No camera device resolved for Screen + Camera"))?;
            args.extend([
                "-use_wallclock_as_timestamps".into(),
                "1".into(),
                "-thread_queue_size".into(),
                "512".into(),
                "-f".into(),
                "v4l2".into(),
                "-framerate".into(),
                "30".into(),
                "-video_size".into(),
                "640x480".into(),
                "-i".into(),
                cam_path.clone(),
            ]);
        }

        // Audio inputs
        let audio_base_idx = if has_pip_cam { 2 } else { 1 };
        let mut audio_inputs: Vec<(String, f32, bool)> = Vec::new(); // (pulse_dev, volume, is_mic)
        if let Some(mic) = &sess.mic_device_resolved {
            audio_inputs.push((mic.clone(), sess.config.audio.mic_gain.clamp(0.0, 4.0), true));
        }
        if let Some(sys) = &sess.sys_device_resolved {
            audio_inputs.push((sys.clone(), sess.config.audio.system_volume.clamp(0.0, 2.0), false));
        }

        for (dev, _, _) in &audio_inputs {
            args.extend([
                "-use_wallclock_as_timestamps".into(),
                "1".into(),
                "-thread_queue_size".into(),
                "1024".into(),
                "-f".into(),
                "pulse".into(),
                "-i".into(),
                dev.clone(),
            ]);
        }

        // Video filter chain
        let mut vf_parts: Vec<String> = Vec::new();
        if sess.portal.is_some() && sess.config.mode == CaptureMode::Region && sess.config.source_kind != SourceTargetKind::OnlyCamera {
            if let Some(r) = &sess.config.region {
                let w = r.width.max(16) - (r.width.max(16) % 2);
                let h = r.height.max(16) - (r.height.max(16) % 2);
                vf_parts.push(format!("crop={w}:{h}:{}:{}", r.x.max(0), r.y.max(0)));
            }
        }
        if let Some((rw, rh)) = parse_resolution(&sess.config.resolution) {
            vf_parts.push(format!("scale={rw}:{rh}:flags=lanczos"));
        } else {
            vf_parts.push("scale=trunc(iw/2)*2:trunc(ih/2)*2".to_string());
        }

        if has_pip_cam {
            let pip_xy = match sess.config.camera_pip_position.as_str() {
                "top_left" => "24:24",
                "top_right" => "W-w-24:24",
                "bottom_left" => "24:H-h-24",
                _ => "W-w-24:H-h-24",
            };
            let bg_chain = vf_parts.join(",");
            let hw_suf = hw_vf_suffix.map(|s| format!(",{s}")).unwrap_or_default();
            let mut fc = format!(
                "[0:v]{bg_chain}[bg];[1:v]scale=320:-1[cam];[bg][cam]overlay={pip_xy}:shortest=1{hw_suf}[vout]"
            );
            if audio_inputs.is_empty() {
                args.extend(["-filter_complex".into(), fc, "-map".into(), "[vout]".into(), "-an".into()]);
            } else if audio_inputs.len() == 1 {
                let vol = audio_inputs[0].1;
                fc.push_str(&format!(
                    ";[{audio_base_idx}:a]aresample=async=1:first_pts=0,volume={vol:.2}[aout]"
                ));
                args.extend([
                    "-filter_complex".into(),
                    fc,
                    "-map".into(),
                    "[vout]".into(),
                    "-map".into(),
                    "[aout]".into(),
                ]);
            } else if sess.effective_audio_mode == AudioTrackMode::SeparateTracks {
                let mic_vol = audio_inputs[0].1;
                let sys_vol = audio_inputs[1].1;
                let idx1 = audio_base_idx;
                let idx2 = audio_base_idx + 1;
                fc.push_str(&format!(
                    ";[{idx1}:a]aresample=async=1:first_pts=0,volume={mic_vol:.2}[a_mic];[{idx2}:a]aresample=async=1:first_pts=0,volume={sys_vol:.2}[a_sys]"
                ));
                args.extend([
                    "-filter_complex".into(),
                    fc,
                    "-map".into(),
                    "[vout]".into(),
                    "-map".into(),
                    "[a_mic]".into(),
                    "-map".into(),
                    "[a_sys]".into(),
                ]);
            } else {
                let mic_vol = audio_inputs[0].1;
                let sys_vol = audio_inputs[1].1;
                let idx1 = audio_base_idx;
                let idx2 = audio_base_idx + 1;
                fc.push_str(&format!(
                    ";[{idx1}:a]aresample=async=1:first_pts=0,volume={mic_vol:.2}[a1];[{idx2}:a]aresample=async=1:first_pts=0,volume={sys_vol:.2}[a2];[a1][a2]amix=inputs=2:duration=longest:dropout_transition=0[aout]"
                ));
                args.extend([
                    "-filter_complex".into(),
                    fc,
                    "-map".into(),
                    "[vout]".into(),
                    "-map".into(),
                    "[aout]".into(),
                ]);
            }
        } else {
            if let Some(suffix) = hw_vf_suffix {
                vf_parts.push(suffix);
            }
            if !vf_parts.is_empty() {
                args.extend(["-vf".into(), vf_parts.join(",")]);
            }

            // Audio filter / mapping
            if audio_inputs.is_empty() {
                args.extend(["-map".into(), "0:v".into(), "-an".into()]);
            } else if audio_inputs.len() == 1 {
                let vol = audio_inputs[0].1;
                args.extend([
                    "-map".into(),
                    "0:v".into(),
                    "-map".into(),
                    format!("{audio_base_idx}:a"),
                    "-af".into(),
                    format!("aresample=async=1:first_pts=0,volume={vol:.2}"),
                ]);
            } else if sess.effective_audio_mode == AudioTrackMode::SeparateTracks {
                let mic_vol = audio_inputs[0].1;
                let sys_vol = audio_inputs[1].1;
                let idx1 = audio_base_idx;
                let idx2 = audio_base_idx + 1;
                args.extend([
                    "-filter_complex".into(),
                    format!(
                        "[{idx1}:a]aresample=async=1:first_pts=0,volume={mic_vol:.2}[a_mic];[{idx2}:a]aresample=async=1:first_pts=0,volume={sys_vol:.2}[a_sys]"
                    ),
                    "-map".into(),
                    "0:v".into(),
                    "-map".into(),
                    "[a_mic]".into(),
                    "-map".into(),
                    "[a_sys]".into(),
                ]);
            } else {
                let mic_vol = audio_inputs[0].1;
                let sys_vol = audio_inputs[1].1;
                let idx1 = audio_base_idx;
                let idx2 = audio_base_idx + 1;
                args.extend([
                    "-filter_complex".into(),
                    format!(
                        "[{idx1}:a]aresample=async=1:first_pts=0,volume={mic_vol:.2}[a1];[{idx2}:a]aresample=async=1:first_pts=0,volume={sys_vol:.2}[a2];[a1][a2]amix=inputs=2:duration=longest:dropout_transition=0[aout]"
                    ),
                    "-map".into(),
                    "0:v".into(),
                    "-map".into(),
                    "[aout]".into(),
                ]);
            }
        }

        args.extend(video_enc_args);
        if !audio_inputs.is_empty() {
            args.extend(build_audio_codec_args(
                &target_format,
                sess.config.audio.audio_bitrate_kbps,
            ));
        }
        args.push(seg_str);

        let mut ff_cmd = Command::new(ffmpeg_path);
        ff_cmd.args(&args);
        if let Some(stdin_pipe) = gst_stdout {
            ff_cmd.stdin(stdin_pipe);
        } else {
            ff_cmd.stdin(Stdio::piped());
        }
        ff_cmd.stdout(Stdio::null()).stderr(Stdio::piped());

        let mut ff_child = ff_cmd
            .spawn()
            .map_err(|e| anyhow!("Failed to start FFmpeg: {e}"))?;

        if let Some(stderr) = ff_child.stderr.take() {
            let app_c = self.app.clone();
            std::thread::spawn(move || {
                let reader = BufReader::new(stderr);
                for line in reader.lines().map_while(Result::ok) {
                    let lower = line.to_lowercase();
                    if lower.contains("error") || lower.contains("cannot open") || lower.contains("disconnected") {
                        let _ = app_c.emit("recording-log", line);
                    }
                }
            });
        }

        sess.active = Some(ActiveSegmentProcesses {
            gst_child,
            ffmpeg_child: ff_child,
            segment_path: seg_path,
            is_tab_stream: false,
        });

        Ok(())
    }

    async fn finalize_active_segment(&self, sess: &mut RecordingSession) {
        let Some(mut active) = sess.active.take() else {
            return;
        };

        if let Some(started) = sess.segment_started_at.take() {
            sess.accumulated_ms += started.elapsed().as_millis() as u64;
        }

        if active.is_tab_stream {
            let _ = self.browser_hub.stop_tab_stream().await;
            if active.segment_path.exists() && fs::metadata(&active.segment_path).map(|m| m.len() > 0).unwrap_or(false) {
                sess.segments.push(active.segment_path);
            }
            return;
        }

        // If GStreamer is feeding FFmpeg via pipe, terminate GStreamer cleanly first so FFmpeg sees EOF!
        if let Some(mut gst) = active.gst_child.take() {
            unsafe {
                libc::kill(gst.id() as libc::pid_t, libc::SIGINT);
            }
            let _ = wait_child_with_timeout(&mut gst, Duration::from_secs(3));
        } else if let Some(mut stdin) = active.ffmpeg_child.stdin.take() {
            let _ = stdin.write_all(b"q\n");
            let _ = stdin.flush();
        }

        let exited = wait_child_with_timeout(&mut active.ffmpeg_child, Duration::from_secs(5));
        if !exited {
            unsafe {
                libc::kill(active.ffmpeg_child.id() as libc::pid_t, libc::SIGINT);
            }
            let _ = wait_child_with_timeout(&mut active.ffmpeg_child, Duration::from_secs(3));
        }

        if active.segment_path.exists()
            && fs::metadata(&active.segment_path)
                .map(|m| m.len() > 256)
                .unwrap_or(false)
        {
            sess.segments.push(active.segment_path);
        }
    }

    pub async fn pause(&self) -> Result<RecordingStatus> {
        let mut guard = self.session.lock().await;
        let sess = guard
            .as_mut()
            .ok_or_else(|| anyhow!("No active recording session"))?;
        if sess.state != RecordingState::Recording {
            return Err(anyhow!("Recording is not currently running"));
        }
        self.finalize_active_segment(sess).await;
        sess.state = RecordingState::Paused;
        let status = build_status(sess);
        let _ = self.app.emit("recording-status", status.clone());
        Ok(status)
    }

    pub async fn resume(&self, ffmpeg_path: &str) -> Result<RecordingStatus> {
        let mut guard = self.session.lock().await;
        let sess = guard
            .as_mut()
            .ok_or_else(|| anyhow!("No active recording session"))?;
        if sess.state != RecordingState::Paused {
            return Err(anyhow!("Recording is not paused"));
        }
        self.spawn_next_segment(sess, ffmpeg_path).await?;
        sess.state = RecordingState::Recording;
        sess.segment_started_at = Some(Instant::now());
        let status = build_status(sess);
        let _ = self.app.emit("recording-status", status.clone());
        Ok(status)
    }

    pub async fn stop(&self, ffmpeg_path: &str, ffprobe_path: &str) -> Result<MediaMetadata> {
        let mut sess = {
            let mut guard = self.session.lock().await;
            let mut s = guard
                .take()
                .ok_or_else(|| anyhow!("No active recording session"))?;
            s.state = RecordingState::Finalizing;
            let _ = self.app.emit("recording-status", build_status(&s));
            s
        };

        self.finalize_active_segment(&mut sess).await;
        // Drop portal session after all segments are closed
        sess.portal = None;
        self.restore_controller_after_recording();

        if sess.segments.is_empty() {
            let _ = fs::remove_dir_all(&sess.temp_dir);
            return Err(anyhow!(
                "No video data was captured. Please verify your capture permissions and audio devices."
            ));
        }

        let merged_intermediate = sess.temp_dir.join("merged.mkv");
        let source_for_final = if sess.segments.len() == 1 {
            sess.segments[0].clone()
        } else {
            let list_file = sess.temp_dir.join("concat.txt");
            let mut list_content = String::new();
            for seg in &sess.segments {
                let escaped = seg.to_string_lossy().replace('\'', "'\\''");
                list_content.push_str(&format!("file '{escaped}'\n"));
            }
            fs::write(&list_file, list_content)?;
            let out = Command::new(ffmpeg_path)
                .args([
                    "-y",
                    "-hide_banner",
                    "-loglevel",
                    "error",
                    "-f",
                    "concat",
                    "-safe",
                    "0",
                    "-i",
                    &list_file.to_string_lossy(),
                    "-map",
                    "0",
                    "-c",
                    "copy",
                    &merged_intermediate.to_string_lossy(),
                ])
                .output()?;
            if !out.status.success() {
                return Err(anyhow!(
                    "Failed to stitch paused segments: {}",
                    String::from_utf8_lossy(&out.stderr)
                ));
            }
            merged_intermediate
        };

        let out_str = sess.final_output_path.to_string_lossy().to_string();

        if sess.config.format == OutputFormat::Gif {
            convert_to_gif(
                ffmpeg_path,
                &source_for_final.to_string_lossy(),
                &out_str,
                &sess.config.gif,
            )?;
        } else if sess.config.mode == CaptureMode::BrowserTab {
            // Browser extension streams WebM; transcode/mux cleanly into target container + optional mic
            let (enc_name, backend) = resolve_encoder_name(
                ffmpeg_path,
                &sess.config.format,
                &sess.config.codec,
                &sess.config.hw_accel,
            );
            let (pre_args, v_args, vf_suffix) = build_encoder_args(
                &enc_name,
                &backend,
                &sess.config.codec,
                &sess.config.quality,
                sess.config.crf,
                sess.config.video_bitrate_kbps,
                false,
            );
            let mut args = vec![
                "-y".into(),
                "-hide_banner".into(),
                "-loglevel".into(),
                "error".into(),
            ];
            args.extend(pre_args);
            args.extend(["-i".into(), source_for_final.to_string_lossy().to_string()]);
            if let Some(suf) = vf_suffix {
                args.extend(["-vf".into(), format!("scale=trunc(iw/2)*2:trunc(ih/2)*2,{suf}")]);
            } else {
                args.extend(["-vf".into(), "scale=trunc(iw/2)*2:trunc(ih/2)*2".into()]);
            }
            args.extend(v_args);
            args.extend(build_audio_codec_args(
                &sess.config.format,
                sess.config.audio.audio_bitrate_kbps,
            ));
            args.extend(build_container_mux_args(&sess.config.format));
            args.push(out_str.clone());

            let out = Command::new(ffmpeg_path).args(&args).output()?;
            if !out.status.success() {
                return Err(anyhow!(
                    "Browser tab transcode failed: {}",
                    String::from_utf8_lossy(&out.stderr)
                ));
            }
        } else if sess.config.format == OutputFormat::Mkv || sess.config.format == OutputFormat::Webm {
            fs::rename(&source_for_final, &sess.final_output_path)
                .or_else(|_| fs::copy(&source_for_final, &sess.final_output_path).map(|_| ()))?;
        } else {
            // Remux intermediate MKV cleanly into MP4 / MOV / AVI with faststart
            let mut args = vec![
                "-y".into(),
                "-hide_banner".into(),
                "-loglevel".into(),
                "error".into(),
                "-i".into(),
                source_for_final.to_string_lossy().to_string(),
                "-map".into(),
                "0".into(),
                "-c".into(),
                "copy".into(),
            ];
            args.extend(build_container_mux_args(&sess.config.format));
            args.push(out_str.clone());
            let out = Command::new(ffmpeg_path).args(&args).output()?;
            if !out.status.success() {
                return Err(anyhow!(
                    "Container finalization failed: {}",
                    String::from_utf8_lossy(&out.stderr)
                ));
            }
        }

        let _ = fs::remove_dir_all(&sess.temp_dir);

        let thumb_dir = cache_dir().join("thumbs");
        let thumb_name = format!(
            "{}.jpg",
            sess.final_output_path
                .file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| sess.id.clone())
        );
        let thumb_path = thumb_dir.join(thumb_name);
        let thumb_opt = if generate_thumbnail(
            ffmpeg_path,
            &out_str,
            &thumb_path.to_string_lossy(),
            1.0,
        )
        .is_ok()
        {
            Some(thumb_path.to_string_lossy().to_string())
        } else {
            None
        };

        let meta = probe_media(ffprobe_path, &out_str, thumb_opt)?;
        let idle = self.get_status().await;
        let _ = self.app.emit("recording-status", idle);
        let _ = self.app.emit("recording-finished", meta.clone());
        Ok(meta)
    }

    pub async fn toggle_mic_mute(&self) -> Result<bool> {
        let mut guard = self.session.lock().await;
        let sess = guard
            .as_mut()
            .ok_or_else(|| anyhow!("No active recording session"))?;
        sess.config.audio.mic_muted = !sess.config.audio.mic_muted;
        let _ = self.app.emit("recording-status", build_status(sess));
        Ok(sess.config.audio.mic_muted)
    }

    fn apply_controller_exclusion(&self, config: &RecordingConfig) -> Option<String> {
        if !config.exclude_controller {
            return None;
        }
        let Some(ctrl_win) = self.app.get_webview_window("controller") else {
            return None;
        };

        match config.mode {
            CaptureMode::Window | CaptureMode::BrowserWindow | CaptureMode::BrowserTab => {
                Some("Controller excluded: capturing target window/tab surface only.".into())
            }
            CaptureMode::Region => {
                if let Some(r) = &config.region {
                    let y = if r.y > 84 { r.y - 72 } else { r.y + r.height as i32 + 16 };
                    let _ = ctrl_win.set_position(PhysicalPosition::new(r.x.max(16), y));
                    let _ = ctrl_win.show();
                    return Some(
                        "Controller positioned outside the custom capture region.".into(),
                    );
                }
                None
            }
            CaptureMode::Fullscreen => {
                let monitors = crate::capture::list_monitors();
                if monitors.len() > 1 {
                    let target_mon = config
                        .monitor_name
                        .as_deref()
                        .and_then(|n| monitors.iter().find(|m| m.name == n))
                        .or_else(|| monitors.iter().find(|m| m.is_primary))
                        .or_else(|| monitors.first());
                    if let Some(rec_m) = target_mon {
                        if let Some(other) = monitors.iter().find(|m| m.name != rec_m.name) {
                            let _ = ctrl_win.set_position(PhysicalPosition::new(
                                other.x + 40,
                                other.y + 40,
                            ));
                            let _ = ctrl_win.show();
                            return Some(format!(
                                "Controller moved to secondary monitor '{}' to exclude it from capture.",
                                other.name
                            ));
                        }
                    }
                }
                // Single-monitor fullscreen: dock controller to system tray to guarantee zero appearance & zero flicker
                let _ = ctrl_win.hide();
                Some(
                    "Controller docked to system tray during single-monitor fullscreen recording (use tray icon or Ctrl+Shift+R / Ctrl+Shift+P)."
                        .into(),
                )
            }
        }
    }

    fn restore_controller_after_recording(&self) {
        if let Some(ctrl_win) = self.app.get_webview_window("controller") {
            let _ = ctrl_win.show();
        }
    }
}

fn wait_child_with_timeout(child: &mut Child, timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if let Ok(Some(_)) = child.try_wait() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(40));
    }
    false
}

fn build_status(sess: &RecordingSession) -> RecordingStatus {
    let active_ms = sess
        .segment_started_at
        .map(|s| s.elapsed().as_millis() as u64)
        .unwrap_or(0);
    RecordingStatus {
        state: sess.state.clone(),
        session_id: Some(sess.id.clone()),
        elapsed_ms: sess.accumulated_ms + active_ms,
        segment_count: sess.segments.len() + if sess.active.is_some() { 1 } else { 0 },
        output_path: Some(sess.final_output_path.to_string_lossy().to_string()),
        active_mode: Some(sess.config.mode.clone()),
        mic_active: sess.mic_device_resolved.is_some(),
        mic_muted: sess.config.audio.mic_muted,
        system_audio_active: sess.sys_device_resolved.is_some(),
        system_muted: sess.config.audio.system_muted,
        warning: sess.warning.clone(),
        error: sess.error.clone(),
        controller_exclusion_note: sess.exclusion_note.clone(),
    }
}

