use crate::models::*;
use anyhow::Result;
use std::fs;
use std::path::PathBuf;

pub fn config_dir() -> PathBuf {
    let base = dirs::config_dir().unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("linux-recorder");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn default_recordings_dir() -> String {
    let base = dirs::video_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("/tmp"));
    let dir = base.join("LinuxRecorder");
    let _ = fs::create_dir_all(&dir);
    dir.to_string_lossy().to_string()
}

pub fn default_screenshots_dir() -> String {
    let base = dirs::picture_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(|| PathBuf::from("/tmp"));
    let dir = base.join("LinuxRecorder Screenshots");
    let _ = fs::create_dir_all(&dir);
    dir.to_string_lossy().to_string()
}

pub fn cache_dir() -> PathBuf {
    let base = dirs::cache_dir().unwrap_or_else(|| PathBuf::from("/tmp"));
    let dir = base.join("linux-recorder");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub fn default_settings() -> AppSettings {
    AppSettings {
        launch_on_startup: false,
        minimize_to_tray: true,
        show_notifications: true,
        default_recording_dir: default_recordings_dir(),
        default_screenshot_dir: default_screenshots_dir(),
        theme: "dark".to_string(),
        default_mode: CaptureMode::Fullscreen,
        default_resolution: "native".to_string(),
        default_fps: 60,
        default_format: OutputFormat::Mp4,
        default_codec: VideoCodec::H264,
        default_quality: QualityPreset::High,
        default_video_bitrate_kbps: 12000,
        default_mic: None,
        default_system_audio: None,
        default_audio_mode: AudioTrackMode::Mixed,
        default_audio_bitrate_kbps: 192,
        cursor: CursorConfig::default(),
        hw_accel: HardwareAccel::Auto,
        ffmpeg_path: "ffmpeg".to_string(),
        ffprobe_path: "ffprobe".to_string(),
        debug_logging: false,
        exclude_controller: true,
        low_overhead_mode: true,
        shortcuts: ShortcutSettings::default(),
    }
}

pub fn load_settings() -> AppSettings {
    let path = config_dir().join("config.json");
    if let Ok(data) = fs::read_to_string(&path) {
        if let Ok(settings) = serde_json::from_str::<AppSettings>(&data) {
            return settings;
        }
    }
    let settings = default_settings();
    let _ = save_settings(&settings);
    settings
}

pub fn save_settings(settings: &AppSettings) -> Result<()> {
    let _ = fs::create_dir_all(&settings.default_recording_dir);
    let _ = fs::create_dir_all(&settings.default_screenshot_dir);
    let path = config_dir().join("config.json");
    let json = serde_json::to_string_pretty(settings)?;
    fs::write(path, json)?;
    Ok(())
}

pub fn builtin_presets() -> Vec<RecordingPreset> {
    vec![
        RecordingPreset {
            id: "dev-tutorial".into(),
            name: "Developer Tutorial".into(),
            description: "Crisp 1080p60 MP4 with mixed mic + system audio and visible cursor".into(),
            builtin: true,
            config: PresetValues {
                mode: CaptureMode::Fullscreen,
                resolution: "1920x1080".into(),
                fps: 60,
                format: OutputFormat::Mp4,
                codec: VideoCodec::H264,
                quality: QualityPreset::High,
                audio_mode: AudioTrackMode::Mixed,
                show_cursor: true,
                highlight_clicks: true,
                gif_fps: None,
                gif_width: None,
            },
        },
        RecordingPreset {
            id: "youtube".into(),
            name: "YouTube Recording".into(),
            description: "High-bitrate 60fps MKV with separate mic and desktop audio tracks for editing".into(),
            builtin: true,
            config: PresetValues {
                mode: CaptureMode::Fullscreen,
                resolution: "native".into(),
                fps: 60,
                format: OutputFormat::Mkv,
                codec: VideoCodec::H264,
                quality: QualityPreset::High,
                audio_mode: AudioTrackMode::SeparateTracks,
                show_cursor: true,
                highlight_clicks: false,
                gif_fps: None,
                gif_width: None,
            },
        },
        RecordingPreset {
            id: "online-course".into(),
            name: "Online Course".into(),
            description: "Clear 1080p30 MP4 optimized for voice clarity and lecture slides".into(),
            builtin: true,
            config: PresetValues {
                mode: CaptureMode::Window,
                resolution: "1920x1080".into(),
                fps: 30,
                format: OutputFormat::Mp4,
                codec: VideoCodec::H264,
                quality: QualityPreset::Balanced,
                audio_mode: AudioTrackMode::MicOnly,
                show_cursor: true,
                highlight_clicks: true,
                gif_fps: None,
                gif_width: None,
            },
        },
        RecordingPreset {
            id: "presentation".into(),
            name: "Presentation".into(),
            description: "30fps window capture with balanced quality and mixed audio".into(),
            builtin: true,
            config: PresetValues {
                mode: CaptureMode::Window,
                resolution: "native".into(),
                fps: 30,
                format: OutputFormat::Mp4,
                codec: VideoCodec::H264,
                quality: QualityPreset::Balanced,
                audio_mode: AudioTrackMode::Mixed,
                show_cursor: true,
                highlight_clicks: false,
                gif_fps: None,
                gif_width: None,
            },
        },
        RecordingPreset {
            id: "gaming".into(),
            name: "Gaming".into(),
            description: "Smooth 60fps native capture with separate mic and game audio tracks".into(),
            builtin: true,
            config: PresetValues {
                mode: CaptureMode::Fullscreen,
                resolution: "native".into(),
                fps: 60,
                format: OutputFormat::Mkv,
                codec: VideoCodec::H264,
                quality: QualityPreset::High,
                audio_mode: AudioTrackMode::SeparateTracks,
                show_cursor: false,
                highlight_clicks: false,
                gif_fps: None,
                gif_width: None,
            },
        },
        RecordingPreset {
            id: "browser-tutorial".into(),
            name: "Browser Tutorial".into(),
            description: "Capture browser window or extension tab cleanly without desktop clutter".into(),
            builtin: true,
            config: PresetValues {
                mode: CaptureMode::BrowserWindow,
                resolution: "native".into(),
                fps: 60,
                format: OutputFormat::Mp4,
                codec: VideoCodec::H264,
                quality: QualityPreset::High,
                audio_mode: AudioTrackMode::Mixed,
                show_cursor: true,
                highlight_clicks: true,
                gif_fps: None,
                gif_width: None,
            },
        },
        RecordingPreset {
            id: "quick-gif".into(),
            name: "Quick GIF".into(),
            description: "15fps palette-optimized animated GIF ideal for docs, PRs, and issues".into(),
            builtin: true,
            config: PresetValues {
                mode: CaptureMode::Region,
                resolution: "native".into(),
                fps: 30,
                format: OutputFormat::Gif,
                codec: VideoCodec::H264,
                quality: QualityPreset::Balanced,
                audio_mode: AudioTrackMode::None,
                show_cursor: true,
                highlight_clicks: false,
                gif_fps: Some(15),
                gif_width: Some(960),
            },
        },
        RecordingPreset {
            id: "high-quality".into(),
            name: "High Quality".into(),
            description: "Near-lossless MKV capture at native resolution and 60fps".into(),
            builtin: true,
            config: PresetValues {
                mode: CaptureMode::Fullscreen,
                resolution: "native".into(),
                fps: 60,
                format: OutputFormat::Mkv,
                codec: VideoCodec::H265,
                quality: QualityPreset::Lossless,
                audio_mode: AudioTrackMode::SeparateTracks,
                show_cursor: true,
                highlight_clicks: false,
                gif_fps: None,
                gif_width: None,
            },
        },
        RecordingPreset {
            id: "low-file-size".into(),
            name: "Low File Size".into(),
            description: "Compact WebM/VP9 or H.265 30fps recording for fast sharing".into(),
            builtin: true,
            config: PresetValues {
                mode: CaptureMode::Fullscreen,
                resolution: "1280x720".into(),
                fps: 30,
                format: OutputFormat::Webm,
                codec: VideoCodec::Vp9,
                quality: QualityPreset::Compact,
                audio_mode: AudioTrackMode::Mixed,
                show_cursor: true,
                highlight_clicks: false,
                gif_fps: None,
                gif_width: None,
            },
        },
    ]
}

pub fn load_presets() -> Vec<RecordingPreset> {
    let mut presets = builtin_presets();
    let path = config_dir().join("presets.json");
    if let Ok(data) = fs::read_to_string(&path) {
        if let Ok(custom) = serde_json::from_str::<Vec<RecordingPreset>>(&data) {
            for p in custom {
                if !p.builtin {
                    presets.push(p);
                }
            }
        }
    }
    presets
}

pub fn save_custom_presets(presets: &[RecordingPreset]) -> Result<()> {
    let custom: Vec<&RecordingPreset> = presets.iter().filter(|p| !p.builtin).collect();
    let path = config_dir().join("presets.json");
    fs::write(path, serde_json::to_string_pretty(&custom)?)?;
    Ok(())
}

