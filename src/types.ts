export type DisplayServer = "wayland" | "x11" | "unknown";

export type SourceTargetKind = "only_screen" | "screen_camera" | "only_camera";

export type CaptureMode =
  | "fullscreen"
  | "window"
  | "browser_window"
  | "browser_tab"
  | "region";

export type AudioTrackMode =
  | "none"
  | "mic_only"
  | "system_only"
  | "mixed"
  | "separate_tracks";

export type OutputFormat = "mp4" | "mkv" | "webm" | "mov" | "gif" | "avi";

export type VideoCodec = "h264" | "h265" | "av1" | "vp9" | "vp8";

export type QualityPreset = "lossless" | "high" | "balanced" | "compact";

export type HardwareAccel = "auto" | "none" | "nvenc" | "vaapi" | "qsv";

export type RecordingState =
  | "idle"
  | "preparing"
  | "recording"
  | "paused"
  | "finalizing"
  | "error";

export interface RegionRect {
  x: number;
  y: number;
  width: number;
  height: number;
  aspect_ratio?: string | null;
}

export interface CursorConfig {
  show_cursor: boolean;
  show_clicks: boolean;
  highlight_clicks: boolean;
  spotlight: boolean;
  highlight_size: number;
  click_animation: boolean;
  highlight_color: string;
}

export interface AudioConfig {
  mode: AudioTrackMode;
  mic_device: string | null;
  mic_muted: boolean;
  mic_gain: number;
  system_device: string | null;
  system_muted: boolean;
  system_volume: number;
  audio_bitrate_kbps: number;
}

export interface GifOptions {
  fps: number;
  max_width: number;
  palette_quality: string;
}

export interface RecordingConfig {
  source_kind: SourceTargetKind;
  camera_device: string | null;
  camera_pip_position: string;
  mode: CaptureMode;
  monitor_name: string | null;
  window_id: string | null;
  region: RegionRect | null;
  resolution: string;
  fps: number;
  format: OutputFormat;
  codec: VideoCodec;
  quality: QualityPreset;
  crf: number | null;
  video_bitrate_kbps: number | null;
  hw_accel: HardwareAccel;
  audio: AudioConfig;
  cursor: CursorConfig;
  gif: GifOptions;
  exclude_controller: boolean;
  output_dir: string;
  filename_prefix: string;
}

export interface CameraDeviceInfo {
  id: string;
  path: string;
  name: string;
  max_resolution: string;
}

export interface MonitorInfo {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  refresh_hz: number;
  is_primary: boolean;
}

export interface WindowInfo {
  id: string;
  title: string;
  app_class: string;
  pid: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
  is_browser: boolean;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  description: string;
  kind: "microphone" | "system_monitor" | "sink";
  is_default: boolean;
  sample_rate: number | null;
  channels: number | null;
}

export interface AudioLevelEvent {
  rms_db: number;
  peak_db: number;
  normalized: number;
  clipping: boolean;
}

export interface RecordingStatus {
  state: RecordingState;
  session_id: string | null;
  elapsed_ms: number;
  segment_count: number;
  output_path: string | null;
  active_mode: CaptureMode | null;
  mic_active: boolean;
  mic_muted: boolean;
  system_audio_active: boolean;
  system_muted: boolean;
  warning: string | null;
  error: string | null;
  controller_exclusion_note: string | null;
}

export interface AudioStreamMeta {
  index: number;
  codec: string;
  channels: number;
  sample_rate: number;
  bitrate_kbps: number | null;
}

export interface MediaMetadata {
  path: string;
  filename: string;
  duration_secs: number;
  width: number;
  height: number;
  fps: number;
  video_codec: string;
  format_name: string;
  size_bytes: number;
  audio_streams: AudioStreamMeta[];
  created_at: string;
  thumbnail_path: string | null;
}

export interface ScreenshotEntry {
  path: string;
  filename: string;
  format: string;
  width: number;
  height: number;
  size_bytes: number;
  created_at: string;
}

export interface EncoderSupport {
  name: string;
  codec: string;
  hardware: boolean;
  backend: string;
  verified: boolean;
  note: string;
}

export interface DiagnosticsReport {
  distro: string;
  kernel: string;
  desktop_env: string;
  display_server: DisplayServer;
  pipewire_running: boolean;
  pipewire_version: string | null;
  pulse_available: boolean;
  gstreamer_pipewire: boolean;
  ffmpeg_installed: boolean;
  ffmpeg_version: string | null;
  ffprobe_installed: boolean;
  portal_screencast_available: boolean;
  portal_cursor_modes: number;
  portal_source_types: number;
  portal_screenshot_available: boolean;
  encoders: EncoderSupport[];
  storage_path: string;
  storage_free_bytes: number;
  storage_total_bytes: number;
  capabilities_notes: string[];
  warnings: string[];
}

export interface PresetValues {
  mode: CaptureMode;
  resolution: string;
  fps: number;
  format: OutputFormat;
  codec: VideoCodec;
  quality: QualityPreset;
  audio_mode: AudioTrackMode;
  show_cursor: boolean;
  highlight_clicks: boolean;
  gif_fps: number | null;
  gif_width: number | null;
}

export interface RecordingPreset {
  id: string;
  name: string;
  description: string;
  builtin: boolean;
  config: PresetValues;
}

export interface ShortcutSettings {
  toggle_controller: string;
  start_recording: string;
  pause_resume: string;
  stop_recording: string;
  take_screenshot: string;
}

export interface ShortcutBindingStatus {
  id: string;
  label: string;
  shortcut: string;
  registered: boolean;
  backend: string;
  note: string;
}

export interface AppSettings {
  launch_on_startup: boolean;
  minimize_to_tray: boolean;
  show_notifications: boolean;
  default_recording_dir: string;
  default_screenshot_dir: string;
  theme: string;
  default_mode: CaptureMode;
  default_resolution: string;
  default_fps: number;
  default_format: OutputFormat;
  default_codec: VideoCodec;
  default_quality: QualityPreset;
  default_video_bitrate_kbps: number;
  default_mic: string | null;
  default_system_audio: string | null;
  default_audio_mode: AudioTrackMode;
  default_audio_bitrate_kbps: number;
  cursor: CursorConfig;
  hw_accel: HardwareAccel;
  ffmpeg_path: string;
  ffprobe_path: string;
  debug_logging: boolean;
  exclude_controller: boolean;
  low_overhead_mode: boolean;
  shortcuts: ShortcutSettings;
}

export interface TimelineClip {
  id: string;
  source_path: string;
  label: string;
  trim_start: number;
  trim_end: number;
  source_duration: number;
  speed: number;
  volume: number;
  muted: boolean;
}

export interface TextOverlay {
  id: string;
  text: string;
  x_pct: number;
  y_pct: number;
  font_size: number;
  color: string;
  bg_color: string | null;
  start_time: number;
  end_time: number;
}

export interface ShapeOverlay {
  id: string;
  kind: "rect" | "outline";
  x_pct: number;
  y_pct: number;
  w_pct: number;
  h_pct: number;
  color: string;
  thickness: number;
  start_time: number;
  end_time: number;
}

export interface CropFilter {
  enabled: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BackgroundMusicTrack {
  path: string;
  label: string;
  volume: number;
  start_offset: number;
  fade_in: number;
  fade_out: number;
}

export interface EditorProject {
  clips: TimelineClip[];
  crop: CropFilter | null;
  resize_width: number | null;
  resize_height: number | null;
  rotation: number;
  video_fade_in: number;
  video_fade_out: number;
  audio_fade_in: number;
  audio_fade_out: number;
  master_volume: number;
  master_muted: boolean;
  text_overlays: TextOverlay[];
  shape_overlays: ShapeOverlay[];
  bg_music: BackgroundMusicTrack | null;
  export_range_start: number | null;
  export_range_end: number | null;
}

export interface EditorExportOptions {
  output_path: string;
  format: OutputFormat;
  codec: VideoCodec;
  quality: QualityPreset;
  fps: number | null;
  hw_accel: HardwareAccel;
}

export interface BrowserExtensionStatus {
  connected: boolean;
  ws_port: number;
  active_tab_title: string | null;
  active_tab_url: string | null;
  streaming: boolean;
  bytes_received: number;
}

