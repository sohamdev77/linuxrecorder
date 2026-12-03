pub mod audio;
pub mod capture;
pub mod config;
pub mod editor;
pub mod encoding;
pub mod library;
pub mod models;
pub mod recording;
pub mod shortcuts;
pub mod system;

use audio::{list_audio_devices, run_microphone_test, start_live_meter, AudioMonitorHandle};
use capture::{
    list_cameras, list_monitors, list_windows, take_screenshot, BrowserTabHub,
};
use config::{load_presets, load_settings, save_custom_presets, save_settings};
use editor::{ensure_preview_playable, export_editor_project, extract_audio_track, extract_waveform, start_media_server};
use library::{delete_file, list_recordings, list_screenshots, open_in_file_manager, rename_file};
use models::*;
use recording::RecordingManager;
use shortcuts::ShortcutManager;
use std::sync::Arc;
use system::collect_diagnostics;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Listener, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::Mutex;

pub struct AppState {
    pub settings: Arc<Mutex<AppSettings>>,
    pub presets: Arc<Mutex<Vec<RecordingPreset>>>,
    pub recorder: Arc<RecordingManager>,
    pub browser_hub: Arc<BrowserTabHub>,
    pub shortcuts: Arc<ShortcutManager>,
    pub audio_meter: Arc<Mutex<Option<AudioMonitorHandle>>>,
    pub media_server_port: u16,
}

#[tauri::command]
async fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    Ok(state.settings.lock().await.clone())
}

#[tauri::command]
async fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    save_settings(&settings).map_err(|e| e.to_string())?;
    *state.settings.lock().await = settings.clone();
    Ok(settings)
}

#[tauri::command]
async fn get_presets(state: State<'_, AppState>) -> Result<Vec<RecordingPreset>, String> {
    Ok(state.presets.lock().await.clone())
}

#[tauri::command]
async fn save_preset(
    state: State<'_, AppState>,
    preset: RecordingPreset,
) -> Result<Vec<RecordingPreset>, String> {
    let mut guard = state.presets.lock().await;
    if let Some(existing) = guard.iter_mut().find(|p| p.id == preset.id && !p.builtin) {
        *existing = preset;
    } else {
        guard.push(preset);
    }
    save_custom_presets(&guard).map_err(|e| e.to_string())?;
    Ok(guard.clone())
}

#[tauri::command]
async fn delete_preset(
    state: State<'_, AppState>,
    preset_id: String,
) -> Result<Vec<RecordingPreset>, String> {
    let mut guard = state.presets.lock().await;
    guard.retain(|p| p.builtin || p.id != preset_id);
    save_custom_presets(&guard).map_err(|e| e.to_string())?;
    Ok(guard.clone())
}

#[tauri::command]
async fn get_diagnostics(state: State<'_, AppState>) -> Result<DiagnosticsReport, String> {
    let s = state.settings.lock().await.clone();
    Ok(collect_diagnostics(&s.ffmpeg_path, &s.ffprobe_path, &s.default_recording_dir).await)
}

#[tauri::command]
async fn get_monitors() -> Result<Vec<MonitorInfo>, String> {
    Ok(list_monitors())
}

#[tauri::command]
async fn get_cameras(state: State<'_, AppState>) -> Result<Vec<CameraDeviceInfo>, String> {
    let ffmpeg = state.settings.lock().await.ffmpeg_path.clone();
    Ok(list_cameras(&ffmpeg))
}

#[tauri::command]
async fn get_shortcut_statuses(
    state: State<'_, AppState>,
) -> Result<Vec<ShortcutBindingStatus>, String> {
    Ok(state.shortcuts.get_statuses().await)
}

#[tauri::command]
async fn apply_shortcuts(
    app: AppHandle,
    state: State<'_, AppState>,
    shortcuts: ShortcutSettings,
) -> Result<Vec<ShortcutBindingStatus>, String> {
    let res = state
        .shortcuts
        .apply(&app, &shortcuts)
        .await
        .map_err(|e| e.to_string())?;
    let mut s = state.settings.lock().await;
    s.shortcuts = shortcuts;
    save_settings(&s).map_err(|e| e.to_string())?;
    Ok(res)
}

#[tauri::command]
async fn reset_shortcuts(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(ShortcutSettings, Vec<ShortcutBindingStatus>), String> {
    let defaults = ShortcutSettings::default();
    let res = state
        .shortcuts
        .apply(&app, &defaults)
        .await
        .map_err(|e| e.to_string())?;
    let mut s = state.settings.lock().await;
    s.shortcuts = defaults.clone();
    save_settings(&s).map_err(|e| e.to_string())?;
    Ok((defaults, res))
}

#[tauri::command]
async fn get_windows() -> Result<Vec<WindowInfo>, String> {
    Ok(list_windows())
}

#[tauri::command]
async fn get_audio_devices(state: State<'_, AppState>) -> Result<Vec<AudioDeviceInfo>, String> {
    let ffmpeg = state.settings.lock().await.ffmpeg_path.clone();
    Ok(list_audio_devices(&ffmpeg))
}

#[tauri::command]
async fn start_audio_meter(
    app: AppHandle,
    state: State<'_, AppState>,
    device: Option<String>,
    gain: f32,
) -> Result<(), String> {
    let mut guard = state.audio_meter.lock().await;
    if let Some(prev) = guard.take() {
        prev.stop();
    }
    let handle = start_live_meter(app, device, gain).map_err(|e| e.to_string())?;
    *guard = Some(handle);
    Ok(())
}

#[tauri::command]
async fn update_audio_meter_gain(state: State<'_, AppState>, gain: f32) -> Result<(), String> {
    if let Some(handle) = state.audio_meter.lock().await.as_ref() {
        handle.set_gain(gain);
    }
    Ok(())
}

#[tauri::command]
async fn stop_audio_meter(state: State<'_, AppState>) -> Result<(), String> {
    if let Some(prev) = state.audio_meter.lock().await.take() {
        prev.stop();
    }
    Ok(())
}

#[tauri::command]
async fn test_microphone(
    device: Option<String>,
    gain: f32,
) -> Result<AudioLevelEvent, String> {
    tokio::task::spawn_blocking(move || run_microphone_test(device, gain))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_browser_extension_status(
    state: State<'_, AppState>,
) -> Result<BrowserExtensionStatus, String> {
    Ok(state.browser_hub.status.lock().await.clone())
}

#[tauri::command]
async fn start_recording(
    state: State<'_, AppState>,
    config: RecordingConfig,
) -> Result<RecordingStatus, String> {
    // Release live audio meter before recording starts so Pulse/PipeWire avoids duplicate capture
    if let Some(prev) = state.audio_meter.lock().await.take() {
        prev.stop();
    }
    let ffmpeg = state.settings.lock().await.ffmpeg_path.clone();
    state
        .recorder
        .start(config, &ffmpeg)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pause_recording(state: State<'_, AppState>) -> Result<RecordingStatus, String> {
    state.recorder.pause().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn resume_recording(state: State<'_, AppState>) -> Result<RecordingStatus, String> {
    let ffmpeg = state.settings.lock().await.ffmpeg_path.clone();
    state
        .recorder
        .resume(&ffmpeg)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn stop_recording(state: State<'_, AppState>) -> Result<MediaMetadata, String> {
    let s = state.settings.lock().await.clone();
    state
        .recorder
        .stop(&s.ffmpeg_path, &s.ffprobe_path)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_recording_status(state: State<'_, AppState>) -> Result<RecordingStatus, String> {
    Ok(state.recorder.get_status().await)
}

#[tauri::command]
async fn toggle_recording_mic_mute(state: State<'_, AppState>) -> Result<bool, String> {
    state
        .recorder
        .toggle_mic_mute()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn capture_screenshot(
    state: State<'_, AppState>,
    mode: CaptureMode,
    monitor_name: Option<String>,
    window_id: Option<String>,
    region: Option<RegionRect>,
    format: String,
    copy_to_clipboard: bool,
) -> Result<ScreenshotEntry, String> {
    let s = state.settings.lock().await.clone();
    take_screenshot(
        &s.ffmpeg_path,
        mode,
        monitor_name,
        window_id,
        region,
        format,
        &s.default_screenshot_dir,
        copy_to_clipboard,
    )
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_recordings(state: State<'_, AppState>) -> Result<Vec<MediaMetadata>, String> {
    let s = state.settings.lock().await.clone();
    tokio::task::spawn_blocking(move || {
        list_recordings(&s.default_recording_dir, &s.ffmpeg_path, &s.ffprobe_path)
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_screenshots(state: State<'_, AppState>) -> Result<Vec<ScreenshotEntry>, String> {
    let s = state.settings.lock().await.clone();
    tokio::task::spawn_blocking(move || list_screenshots(&s.default_screenshot_dir, &s.ffprobe_path))
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn rename_media_file(old_path: String, new_name: String) -> Result<String, String> {
    rename_file(&old_path, &new_name).map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_media_file(path: String) -> Result<(), String> {
    delete_file(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_file_location(path: String) -> Result<(), String> {
    open_in_file_manager(&path).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_media_server_port(state: State<'_, AppState>) -> Result<u16, String> {
    Ok(state.media_server_port)
}

#[tauri::command]
async fn prepare_editor_preview(
    state: State<'_, AppState>,
    source_path: String,
) -> Result<(String, MediaMetadata, Vec<f32>), String> {
    let s = state.settings.lock().await.clone();
    tokio::task::spawn_blocking(move || {
        let playable = ensure_preview_playable(&s.ffmpeg_path, &source_path)?;
        let meta = encoding::probe_media(&s.ffprobe_path, &source_path, None)?;
        let waveform = extract_waveform(&s.ffmpeg_path, &source_path, 240)?;
        Ok::<_, anyhow::Error>((playable, meta, waveform))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn probe_video_file(
    state: State<'_, AppState>,
    path: String,
) -> Result<MediaMetadata, String> {
    let s = state.settings.lock().await.clone();
    encoding::probe_media(&s.ffprobe_path, &path, None).map_err(|e| e.to_string())
}

#[tauri::command]
async fn export_edited_video(
    app: AppHandle,
    state: State<'_, AppState>,
    project: EditorProject,
    options: EditorExportOptions,
) -> Result<MediaMetadata, String> {
    let s = state.settings.lock().await.clone();
    tokio::task::spawn_blocking(move || {
        export_editor_project(&app, &s.ffmpeg_path, &s.ffprobe_path, &project, &options)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn extract_audio_from_video(
    state: State<'_, AppState>,
    input_path: String,
    output_path: String,
    format: String,
) -> Result<String, String> {
    let ffmpeg = state.settings.lock().await.ffmpeg_path.clone();
    tokio::task::spawn_blocking(move || {
        extract_audio_track(&ffmpeg, &input_path, &output_path, &format)?;
        Ok::<_, anyhow::Error>(output_path)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn transcode_recording(
    app: AppHandle,
    state: State<'_, AppState>,
    source_path: String,
    options: EditorExportOptions,
) -> Result<MediaMetadata, String> {
    let s = state.settings.lock().await.clone();
    let meta = encoding::probe_media(&s.ffprobe_path, &source_path, None).map_err(|e| e.to_string())?;
    let project = EditorProject {
        clips: vec![TimelineClip {
            id: "clip-0".into(),
            source_path,
            label: meta.filename.clone(),
            trim_start: 0.0,
            trim_end: meta.duration_secs.max(0.2),
            source_duration: meta.duration_secs.max(0.2),
            speed: 1.0,
            volume: 1.0,
            muted: false,
        }],
        crop: None,
        resize_width: None,
        resize_height: None,
        rotation: 0,
        video_fade_in: 0.0,
        video_fade_out: 0.0,
        audio_fade_in: 0.0,
        audio_fade_out: 0.0,
        master_volume: 1.0,
        master_muted: false,
        text_overlays: vec![],
        shape_overlays: vec![],
        bg_music: None,
        export_range_start: None,
        export_range_end: None,
    };
    tokio::task::spawn_blocking(move || {
        export_editor_project(&app, &s.ffmpeg_path, &s.ffprobe_path, &project, &options)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_floating_controller(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("controller") {
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(
        &app,
        "controller",
        WebviewUrl::App("index.html#/controller".into()),
    )
    .title("Linux Recorder Controller")
    .inner_size(460.0, 68.0)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .always_on_top(true)
    .skip_taskbar(true)
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn toggle_floating_controller(app: AppHandle) -> Result<bool, String> {
    if let Some(win) = app.get_webview_window("controller") {
        if win.is_visible().unwrap_or(false) {
            let _ = win.hide();
            return Ok(false);
        } else {
            let _ = win.show();
            let _ = win.set_focus();
            return Ok(true);
        }
    }
    open_floating_controller(app).await?;
    Ok(true)
}

#[tauri::command]
async fn close_floating_controller(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("controller") {
        let _ = win.hide();
    }
    Ok(())
}

#[tauri::command]
async fn open_editor_window(app: AppHandle, path: Option<String>) -> Result<(), String> {
    let url = match &path {
        Some(p) if !p.is_empty() => format!("index.html#/editor?path={}", urlencoding::encode(p)),
        _ => "index.html#/editor".to_string(),
    };
    if let Some(win) = app.get_webview_window("editor") {
        if let Some(p) = path {
            let _ = app.emit_to("editor", "editor-open-file", p);
        }
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "editor", WebviewUrl::App(url.into()))
        .title("Linux Recorder — Video Editor")
        .inner_size(1340.0, 840.0)
        .min_inner_size(980.0, 660.0)
        .resizable(true)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn open_region_selector(app: AppHandle, purpose: String) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("region-selector") {
        let _ = win.show();
        let _ = win.set_focus();
        return Ok(());
    }
    let url = format!("index.html#/region-selector?purpose={purpose}");
    WebviewWindowBuilder::new(&app, "region-selector", WebviewUrl::App(url.into()))
        .title("Select Capture Region")
        .fullscreen(true)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn submit_region_selection(
    app: AppHandle,
    region: RegionRect,
    purpose: String,
) -> Result<(), String> {
    let _ = app.emit(
        "region-selected",
        serde_json::json!({ "region": region, "purpose": purpose }),
    );
    if let Some(win) = app.get_webview_window("region-selector") {
        let _ = win.close();
    }
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.set_focus();
    }
    Ok(())
}

#[tauri::command]
async fn cancel_region_selection(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("region-selector") {
        let _ = win.close();
    }
    Ok(())
}

pub fn run() {
    let settings = load_settings();
    let presets = load_presets();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(move |app| {
            let handle = app.handle().clone();
            let media_port = tauri::async_runtime::block_on(async {
                start_media_server().await.unwrap_or(0)
            });

            let browser_hub = BrowserTabHub::start(handle.clone());
            let recorder = RecordingManager::new(handle.clone(), browser_hub.clone());
            let shortcuts_mgr = ShortcutManager::new();

            let init_shortcuts = settings.shortcuts.clone();
            let sm_clone = shortcuts_mgr.clone();
            let h_for_sc = handle.clone();
            tauri::async_runtime::spawn(async move {
                let _ = sm_clone.apply(&h_for_sc, &init_shortcuts).await;
            });

            // Handle global shortcut activations directly in Rust
            let h_act = handle.clone();
            handle.listen("shortcut-triggered", move |ev| {
                let id = ev.payload().trim_matches('"').to_string();
                let h = h_act.clone();
                tauri::async_runtime::spawn(async move {
                    let st = h.state::<AppState>();
                    match id.as_str() {
                        "toggle_controller" => {
                            let _ = toggle_floating_controller(h.clone()).await;
                        }
                        "pause_resume" => {
                            let cur = st.recorder.get_status().await;
                            if cur.state == RecordingState::Recording {
                                let _ = st.recorder.pause().await;
                            } else if cur.state == RecordingState::Paused {
                                let ff = st.settings.lock().await.ffmpeg_path.clone();
                                let _ = st.recorder.resume(&ff).await;
                            }
                        }
                        "stop_recording" => {
                            let s = st.settings.lock().await.clone();
                            let _ = st.recorder.stop(&s.ffmpeg_path, &s.ffprobe_path).await;
                        }
                        "start_recording" => {
                            let cur = st.recorder.get_status().await;
                            if cur.state == RecordingState::Idle {
                                let s = st.settings.lock().await.clone();
                                let cfg = RecordingConfig {
                                    source_kind: SourceTargetKind::OnlyScreen,
                                    camera_device: None,
                                    camera_pip_position: "bottom_right".into(),
                                    mode: s.default_mode.clone(),
                                    monitor_name: None,
                                    window_id: None,
                                    region: None,
                                    resolution: s.default_resolution.clone(),
                                    fps: s.default_fps,
                                    format: s.default_format.clone(),
                                    codec: s.default_codec.clone(),
                                    quality: s.default_quality.clone(),
                                    crf: None,
                                    video_bitrate_kbps: None,
                                    hw_accel: s.hw_accel.clone(),
                                    audio: AudioConfig {
                                        mode: s.default_audio_mode.clone(),
                                        mic_device: s.default_mic.clone(),
                                        mic_muted: false,
                                        mic_gain: 1.0,
                                        system_device: s.default_system_audio.clone(),
                                        system_muted: false,
                                        system_volume: 1.0,
                                        audio_bitrate_kbps: s.default_audio_bitrate_kbps,
                                    },
                                    cursor: s.cursor.clone(),
                                    gif: GifOptions::default(),
                                    exclude_controller: s.exclude_controller,
                                    output_dir: s.default_recording_dir.clone(),
                                    filename_prefix: "Recording".into(),
                                };
                                let _ = st.recorder.start(cfg, &s.ffmpeg_path).await;
                            }
                        }
                        "take_screenshot" => {
                            let s = st.settings.lock().await.clone();
                            if let Ok(shot) = take_screenshot(
                                &s.ffmpeg_path,
                                CaptureMode::Fullscreen,
                                None,
                                None,
                                None,
                                "png".into(),
                                &s.default_screenshot_dir,
                                true,
                            )
                            .await
                            {
                                let _ = h.emit("screenshot-captured", shot);
                            }
                        }
                        _ => {}
                    }
                });
            });

            app.manage(AppState {
                settings: Arc::new(Mutex::new(settings)),
                presets: Arc::new(Mutex::new(presets)),
                recorder: recorder.clone(),
                browser_hub,
                shortcuts: shortcuts_mgr,
                audio_meter: Arc::new(Mutex::new(None)),
                media_server_port: media_port,
            });

            // Build system tray for controller docking & quick stop/pause/show
            let show_item = MenuItem::with_id(app, "show", "Open Linux Recorder", true, None::<&str>)?;
            let ctrl_item = MenuItem::with_id(app, "controller", "Toggle Floating Controller", true, None::<&str>)?;
            let pause_item = MenuItem::with_id(app, "pause_resume", "Pause / Resume Recording", true, None::<&str>)?;
            let stop_item = MenuItem::with_id(app, "stop", "Stop Recording", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &ctrl_item, &pause_item, &stop_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Linux Recorder");
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _tray = tray_builder
                .on_menu_event(move |app_h, event| {
                    match event.id.as_ref() {
                        "show" => {
                            if let Some(w) = app_h.get_webview_window("main") {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                        "controller" => {
                            let h = app_h.clone();
                            tauri::async_runtime::spawn(async move {
                                if let Some(w) = h.get_webview_window("controller") {
                                    if w.is_visible().unwrap_or(false) {
                                        let _ = w.hide();
                                    } else {
                                        let _ = w.show();
                                    }
                                } else {
                                    let _ = open_floating_controller(h).await;
                                }
                            });
                        }
                        "pause_resume" => {
                            let st = app_h.state::<AppState>().recorder.clone();
                            let ffmpeg = app_h.state::<AppState>().settings.clone();
                            tauri::async_runtime::spawn(async move {
                                let cur = st.get_status().await;
                                if cur.state == RecordingState::Recording {
                                    let _ = st.pause().await;
                                } else if cur.state == RecordingState::Paused {
                                    let ff = ffmpeg.lock().await.ffmpeg_path.clone();
                                    let _ = st.resume(&ff).await;
                                }
                            });
                        }
                        "stop" => {
                            let h = app_h.clone();
                            tauri::async_runtime::spawn(async move {
                                let st = h.state::<AppState>();
                                let s = st.settings.lock().await.clone();
                                let _ = st.recorder.stop(&s.ffmpeg_path, &s.ffprobe_path).await;
                            });
                        }
                        "quit" => {
                            app_h.exit(0);
                        }
                        _ => {}
                    }
                })
                .build(app)?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            get_presets,
            save_preset,
            delete_preset,
            get_diagnostics,
            get_monitors,
            get_cameras,
            get_shortcut_statuses,
            apply_shortcuts,
            reset_shortcuts,
            get_windows,
            get_audio_devices,
            start_audio_meter,
            update_audio_meter_gain,
            stop_audio_meter,
            test_microphone,
            get_browser_extension_status,
            start_recording,
            pause_recording,
            resume_recording,
            stop_recording,
            get_recording_status,
            toggle_recording_mic_mute,
            capture_screenshot,
            get_recordings,
            get_screenshots,
            rename_media_file,
            delete_media_file,
            open_file_location,
            get_media_server_port,
            prepare_editor_preview,
            probe_video_file,
            export_edited_video,
            extract_audio_from_video,
            transcode_recording,
            open_floating_controller,
            toggle_floating_controller,
            close_floating_controller,
            open_editor_window,
            open_region_selector,
            submit_region_selection,
            cancel_region_selection,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Linux Recorder");
}

