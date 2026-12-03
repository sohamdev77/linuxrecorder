import { invoke } from "@tauri-apps/api/core";
import type {
  AppSettings,
  AudioDeviceInfo,
  AudioLevelEvent,
  BrowserExtensionStatus,
  CameraDeviceInfo,
  CaptureMode,
  DiagnosticsReport,
  EditorExportOptions,
  EditorProject,
  MediaMetadata,
  MonitorInfo,
  RecordingConfig,
  RecordingPreset,
  RecordingStatus,
  RegionRect,
  ScreenshotEntry,
  ShortcutBindingStatus,
  ShortcutSettings,
  WindowInfo,
} from "../types";

export const api = {
  getSettings: () => invoke<AppSettings>("get_settings"),
  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>("update_settings", { settings }),
  getPresets: () => invoke<RecordingPreset[]>("get_presets"),
  savePreset: (preset: RecordingPreset) =>
    invoke<RecordingPreset[]>("save_preset", { preset }),
  deletePreset: (presetId: string) =>
    invoke<RecordingPreset[]>("delete_preset", { presetId }),

  getDiagnostics: () => invoke<DiagnosticsReport>("get_diagnostics"),
  getMonitors: () => invoke<MonitorInfo[]>("get_monitors"),
  getCameras: () => invoke<CameraDeviceInfo[]>("get_cameras"),
  getShortcutStatuses: () =>
    invoke<ShortcutBindingStatus[]>("get_shortcut_statuses"),
  applyShortcuts: (shortcuts: ShortcutSettings) =>
    invoke<ShortcutBindingStatus[]>("apply_shortcuts", { shortcuts }),
  resetShortcuts: () =>
    invoke<[ShortcutSettings, ShortcutBindingStatus[]]>("reset_shortcuts"),
  getWindows: () => invoke<WindowInfo[]>("get_windows"),
  getAudioDevices: () => invoke<AudioDeviceInfo[]>("get_audio_devices"),

  startAudioMeter: (device: string | null, gain: number) =>
    invoke<void>("start_audio_meter", { device, gain }),
  updateAudioMeterGain: (gain: number) =>
    invoke<void>("update_audio_meter_gain", { gain }),
  stopAudioMeter: () => invoke<void>("stop_audio_meter"),
  testMicrophone: (device: string | null, gain: number) =>
    invoke<AudioLevelEvent>("test_microphone", { device, gain }),

  getBrowserExtensionStatus: () =>
    invoke<BrowserExtensionStatus>("get_browser_extension_status"),

  startRecording: (config: RecordingConfig) =>
    invoke<RecordingStatus>("start_recording", { config }),
  pauseRecording: () => invoke<RecordingStatus>("pause_recording"),
  resumeRecording: () => invoke<RecordingStatus>("resume_recording"),
  stopRecording: () => invoke<MediaMetadata>("stop_recording"),
  getRecordingStatus: () => invoke<RecordingStatus>("get_recording_status"),
  toggleRecordingMicMute: () => invoke<boolean>("toggle_recording_mic_mute"),

  captureScreenshot: (params: {
    mode: CaptureMode;
    monitorName: string | null;
    windowId: string | null;
    region: RegionRect | null;
    format: string;
    copyToClipboard: boolean;
  }) => invoke<ScreenshotEntry>("capture_screenshot", params),

  getRecordings: () => invoke<MediaMetadata[]>("get_recordings"),
  getScreenshots: () => invoke<ScreenshotEntry[]>("get_screenshots"),
  renameMediaFile: (oldPath: string, newName: string) =>
    invoke<string>("rename_media_file", { oldPath, newName }),
  deleteMediaFile: (path: string) => invoke<void>("delete_media_file", { path }),
  openFileLocation: (path: string) => invoke<void>("open_file_location", { path }),

  getMediaServerPort: () => invoke<number>("get_media_server_port"),
  prepareEditorPreview: (sourcePath: string) =>
    invoke<[string, MediaMetadata, number[]]>("prepare_editor_preview", {
      sourcePath,
    }),
  probeVideoFile: (path: string) =>
    invoke<MediaMetadata>("probe_video_file", { path }),
  exportEditedVideo: (project: EditorProject, options: EditorExportOptions) =>
    invoke<MediaMetadata>("export_edited_video", { project, options }),
  extractAudioFromVideo: (
    inputPath: string,
    outputPath: string,
    format: string
  ) =>
    invoke<string>("extract_audio_from_video", {
      inputPath,
      outputPath,
      format,
    }),
  transcodeRecording: (sourcePath: string, options: EditorExportOptions) =>
    invoke<MediaMetadata>("transcode_recording", { sourcePath, options }),

  openFloatingController: () => invoke<void>("open_floating_controller"),
  toggleFloatingController: () => invoke<boolean>("toggle_floating_controller"),
  closeFloatingController: () => invoke<void>("close_floating_controller"),
  openEditorWindow: (path: string | null) =>
    invoke<void>("open_editor_window", { path }),
  openRegionSelector: (purpose: string) =>
    invoke<void>("open_region_selector", { purpose }),
  submitRegionSelection: (region: RegionRect, purpose: string) =>
    invoke<void>("submit_region_selection", { region, purpose }),
  cancelRegionSelection: () => invoke<void>("cancel_region_selection"),
};

export function mediaUrl(port: number, filePath: string): string {
  if (!port || !filePath) return "";
  return `http://127.0.0.1:${port}/media?path=${encodeURIComponent(filePath)}`;
}

export function formatDuration(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "00:00";
  const total = Math.floor(secs);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s
      .toString()
      .padStart(2, "0")}`;
  }
  return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, i);
  return `${val.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

