use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DisplayServer {
    Wayland,
    X11,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SourceTargetKind {
    OnlyScreen,
    ScreenCamera,
    OnlyCamera,
}

impl Default for SourceTargetKind {
    fn default() -> Self {
        Self::OnlyScreen
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CaptureMode {
    Fullscreen,
    Window,
    BrowserWindow,
    BrowserTab,
    Region,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AudioTrackMode {
    None,
    MicOnly,
    SystemOnly,
    Mixed,
    SeparateTracks,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OutputFormat {
    Mp4,
    Mkv,
    Webm,
    Mov,
    Gif,
    Avi,
}

impl OutputFormat {
    pub fn extension(&self) -> &'static str {
        match self {
            OutputFormat::Mp4 => "mp4",
            OutputFormat::Mkv => "mkv",
            OutputFormat::Webm => "webm",
            OutputFormat::Mov => "mov",
            OutputFormat::Gif => "gif",
            OutputFormat::Avi => "avi",
        }
    }

    pub fn supports_multiple_audio_tracks(&self) -> bool {
        matches!(self, OutputFormat::Mkv | OutputFormat::Mp4 | OutputFormat::Mov)
    }

    pub fn supports_audio(&self) -> bool {
        !matches!(self, OutputFormat::Gif)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum VideoCodec {
    H264,
    H265,
    Av1,
    Vp9,
    Vp8,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum QualityPreset {
    Lossless,
    High,
    Balanced,
    Compact,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum HardwareAccel {
    Auto,
    None,
    Nvenc,
    Vaapi,
    Qsv,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RegionRect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub aspect_ratio: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CursorConfig {
    pub show_cursor: bool,
    pub show_clicks: bool,
    pub highlight_clicks: bool,
    pub spotlight: bool,
    pub highlight_size: u32,
    pub click_animation: bool,
    pub highlight_color: String,
}

impl Default for CursorConfig {
    fn default() -> Self {
        Self {
            show_cursor: true,
            show_clicks: true,
            highlight_clicks: false,
            spotlight: false,
            highlight_size: 36,
            click_animation: true,
            highlight_color: "#22d3ee".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioConfig {
    pub mode: AudioTrackMode,
    pub mic_device: Option<String>,
    pub mic_muted: bool,
    pub mic_gain: f32,
    pub system_device: Option<String>,
    pub system_muted: bool,
    pub system_volume: f32,
    pub audio_bitrate_kbps: u32,
}

impl Default for AudioConfig {
    fn default() -> Self {
        Self {
            mode: AudioTrackMode::Mixed,
            mic_device: None,
            mic_muted: false,
            mic_gain: 1.0,
            system_device: None,
            system_muted: false,
            system_volume: 1.0,
            audio_bitrate_kbps: 192,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GifOptions {
    pub fps: u32,
    pub max_width: u32,
    pub palette_quality: String,
}

impl Default for GifOptions {
    fn default() -> Self {
        Self {
            fps: 15,
            max_width: 960,
            palette_quality: "diff".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingConfig {
    #[serde(default)]
    pub source_kind: SourceTargetKind,
    #[serde(default)]
    pub camera_device: Option<String>,
    #[serde(default = "default_pip_pos")]
    pub camera_pip_position: String,
    pub mode: CaptureMode,
    pub monitor_name: Option<String>,
    pub window_id: Option<String>,
    pub region: Option<RegionRect>,
    pub resolution: String, // "native", "3840x2160", "2560x1440", "1920x1080", "1280x720", "854x480"
    pub fps: u32,
    pub format: OutputFormat,
    pub codec: VideoCodec,
    pub quality: QualityPreset,
    pub crf: Option<u32>,
    pub video_bitrate_kbps: Option<u32>,
    pub hw_accel: HardwareAccel,
    pub audio: AudioConfig,
    pub cursor: CursorConfig,
    pub gif: GifOptions,
    pub exclude_controller: bool,
    pub output_dir: String,
    pub filename_prefix: String,
}

fn default_pip_pos() -> String {
    "bottom_right".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CameraDeviceInfo {
    pub id: String,
    pub path: String,
    pub name: String,
    pub max_resolution: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonitorInfo {
    pub id: String,
    pub name: String,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub refresh_hz: f32,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WindowInfo {
    pub id: String,
    pub title: String,
    pub app_class: String,
    pub pid: Option<u32>,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub is_browser: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub description: String,
    pub kind: String, // "microphone" | "system_monitor" | "sink"
    pub is_default: bool,
    pub sample_rate: Option<u32>,
    pub channels: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioLevelEvent {
    pub rms_db: f32,
    pub peak_db: f32,
    pub normalized: f32,
    pub clipping: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RecordingState {
    Idle,
    Preparing,
    Recording,
    Paused,
    Finalizing,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingStatus {
    pub state: RecordingState,
    pub session_id: Option<String>,
    pub elapsed_ms: u64,
    pub segment_count: usize,
    pub output_path: Option<String>,
    pub active_mode: Option<CaptureMode>,
    pub mic_active: bool,
    pub mic_muted: bool,
    pub system_audio_active: bool,
    pub system_muted: bool,
    pub warning: Option<String>,
    pub error: Option<String>,
    pub controller_exclusion_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioStreamMeta {
    pub index: usize,
    pub codec: String,
    pub channels: u32,
    pub sample_rate: u32,
    pub bitrate_kbps: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaMetadata {
    pub path: String,
    pub filename: String,
    pub duration_secs: f64,
    pub width: u32,
    pub height: u32,
    pub fps: f64,
    pub video_codec: String,
    pub format_name: String,
    pub size_bytes: u64,
    pub audio_streams: Vec<AudioStreamMeta>,
    pub created_at: String,
    pub thumbnail_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScreenshotEntry {
    pub path: String,
    pub filename: String,
    pub format: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: u64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EncoderSupport {
    pub name: String,
    pub codec: String,
    pub hardware: bool,
    pub backend: String,
    pub verified: bool,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticsReport {
    pub distro: String,
    pub kernel: String,
    pub desktop_env: String,
    pub display_server: DisplayServer,
    pub pipewire_running: bool,
    pub pipewire_version: Option<String>,
    pub pulse_available: bool,
    pub gstreamer_pipewire: bool,
    pub ffmpeg_installed: bool,
    pub ffmpeg_version: Option<String>,
    pub ffprobe_installed: bool,
    pub portal_screencast_available: bool,
    pub portal_cursor_modes: u32,
    pub portal_source_types: u32,
    pub portal_screenshot_available: bool,
    pub encoders: Vec<EncoderSupport>,
    pub storage_path: String,
    pub storage_free_bytes: u64,
    pub storage_total_bytes: u64,
    pub capabilities_notes: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecordingPreset {
    pub id: String,
    pub name: String,
    pub description: String,
    pub builtin: bool,
    pub config: PresetValues,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetValues {
    pub mode: CaptureMode,
    pub resolution: String,
    pub fps: u32,
    pub format: OutputFormat,
    pub codec: VideoCodec,
    pub quality: QualityPreset,
    pub audio_mode: AudioTrackMode,
    pub show_cursor: bool,
    pub highlight_clicks: bool,
    pub gif_fps: Option<u32>,
    pub gif_width: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShortcutSettings {
    pub toggle_controller: String,
    pub start_recording: String,
    pub pause_resume: String,
    pub stop_recording: String,
    pub take_screenshot: String,
}

impl Default for ShortcutSettings {
    fn default() -> Self {
        Self {
            toggle_controller: "Ctrl+Shift+R".to_string(),
            start_recording: "Ctrl+Shift+Enter".to_string(),
            pause_resume: "Ctrl+Shift+P".to_string(),
            stop_recording: "Ctrl+Shift+S".to_string(),
            take_screenshot: "Ctrl+Shift+4".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShortcutBindingStatus {
    pub id: String,
    pub label: String,
    pub shortcut: String,
    pub registered: bool,
    pub backend: String,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub launch_on_startup: bool,
    pub minimize_to_tray: bool,
    pub show_notifications: bool,
    pub default_recording_dir: String,
    pub default_screenshot_dir: String,
    pub theme: String,
    pub default_mode: CaptureMode,
    pub default_resolution: String,
    pub default_fps: u32,
    pub default_format: OutputFormat,
    pub default_codec: VideoCodec,
    pub default_quality: QualityPreset,
    pub default_video_bitrate_kbps: u32,
    pub default_mic: Option<String>,
    pub default_system_audio: Option<String>,
    pub default_audio_mode: AudioTrackMode,
    pub default_audio_bitrate_kbps: u32,
    pub cursor: CursorConfig,
    pub hw_accel: HardwareAccel,
    pub ffmpeg_path: String,
    pub ffprobe_path: String,
    pub debug_logging: bool,
    pub exclude_controller: bool,
    #[serde(default = "default_true")]
    pub low_overhead_mode: bool,
    pub shortcuts: ShortcutSettings,
}

fn default_true() -> bool {
    true
}

// --- Video Editor Models ---

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TimelineClip {
    pub id: String,
    pub source_path: String,
    pub label: String,
    pub trim_start: f64,
    pub trim_end: f64,
    pub source_duration: f64,
    pub speed: f64,
    pub volume: f64,
    pub muted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextOverlay {
    pub id: String,
    pub text: String,
    pub x_pct: f64,
    pub y_pct: f64,
    pub font_size: u32,
    pub color: String,
    pub bg_color: Option<String>,
    pub start_time: f64,
    pub end_time: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShapeOverlay {
    pub id: String,
    pub kind: String, // "rect" | "outline"
    pub x_pct: f64,
    pub y_pct: f64,
    pub w_pct: f64,
    pub h_pct: f64,
    pub color: String,
    pub thickness: u32,
    pub start_time: f64,
    pub end_time: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CropFilter {
    pub enabled: bool,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackgroundMusicTrack {
    pub path: String,
    pub label: String,
    pub volume: f64,
    pub start_offset: f64,
    pub fade_in: f64,
    pub fade_out: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditorProject {
    pub clips: Vec<TimelineClip>,
    pub crop: Option<CropFilter>,
    pub resize_width: Option<u32>,
    pub resize_height: Option<u32>,
    pub rotation: u32, // 0, 90, 180, 270
    pub video_fade_in: f64,
    pub video_fade_out: f64,
    pub audio_fade_in: f64,
    pub audio_fade_out: f64,
    pub master_volume: f64,
    pub master_muted: bool,
    pub text_overlays: Vec<TextOverlay>,
    pub shape_overlays: Vec<ShapeOverlay>,
    pub bg_music: Option<BackgroundMusicTrack>,
    pub export_range_start: Option<f64>,
    pub export_range_end: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EditorExportOptions {
    pub output_path: String,
    pub format: OutputFormat,
    pub codec: VideoCodec,
    pub quality: QualityPreset,
    pub fps: Option<u32>,
    pub hw_accel: HardwareAccel,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BrowserExtensionStatus {
    pub connected: bool,
    pub ws_port: u16,
    pub active_tab_title: Option<String>,
    pub active_tab_url: Option<String>,
    pub streaming: bool,
    pub bytes_received: u64,
}

