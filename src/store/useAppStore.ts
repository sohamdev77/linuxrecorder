import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api } from "../lib/tauri";
import type {
  AppSettings,
  AudioDeviceInfo,
  AudioLevelEvent,
  BrowserExtensionStatus,
  DiagnosticsReport,
  MediaMetadata,
  MonitorInfo,
  RecordingConfig,
  RecordingPreset,
  RecordingStatus,
  RegionRect,
  ScreenshotEntry,
  WindowInfo,
} from "../types";

export type NavPage =
  | "home"
  | "recorder"
  | "editor"
  | "recordings"
  | "screenshots"
  | "settings";

export interface ToastMessage {
  id: number;
  kind: "info" | "success" | "warning" | "error";
  message: string;
}

const DEFAULT_CONFIG: RecordingConfig = {
  mode: "fullscreen",
  monitor_name: null,
  window_id: null,
  region: { x: 100, y: 100, width: 1280, height: 720, aspect_ratio: "16:9" },
  resolution: "native",
  fps: 60,
  format: "mp4",
  codec: "h264",
  quality: "high",
  crf: null,
  video_bitrate_kbps: null,
  hw_accel: "auto",
  audio: {
    mode: "mixed",
    mic_device: null,
    mic_muted: false,
    mic_gain: 1.0,
    system_device: null,
    system_muted: false,
    system_volume: 1.0,
    audio_bitrate_kbps: 192,
  },
  cursor: {
    show_cursor: true,
    show_clicks: true,
    highlight_clicks: false,
    spotlight: false,
    highlight_size: 36,
    click_animation: true,
    highlight_color: "#22d3ee",
  },
  gif: {
    fps: 15,
    max_width: 960,
    palette_quality: "diff",
  },
  exclude_controller: true,
  output_dir: "",
  filename_prefix: "Recording",
};

interface AppStore {
  initialized: boolean;
  activePage: NavPage;
  settings: AppSettings | null;
  presets: RecordingPreset[];
  diagnostics: DiagnosticsReport | null;
  monitors: MonitorInfo[];
  windows: WindowInfo[];
  audioDevices: AudioDeviceInfo[];
  audioLevel: AudioLevelEvent;
  browserExt: BrowserExtensionStatus;
  recordingConfig: RecordingConfig;
  recordingStatus: RecordingStatus;
  recordings: MediaMetadata[];
  screenshots: ScreenshotEntry[];
  mediaServerPort: number;
  editorTargetPath: string | null;
  toasts: ToastMessage[];

  init: () => Promise<void>;
  setPage: (page: NavPage) => void;
  showToast: (kind: ToastMessage["kind"], message: string) => void;
  dismissToast: (id: number) => void;
  refreshDevices: () => Promise<void>;
  refreshDiagnostics: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  updateSettings: (settings: AppSettings) => Promise<void>;
  saveCustomPreset: (preset: RecordingPreset) => Promise<void>;
  deleteCustomPreset: (id: string) => Promise<void>;
  applyPreset: (preset: RecordingPreset) => void;
  patchRecordingConfig: (patch: Partial<RecordingConfig>) => void;
  openInEditor: (path: string) => void;
}

export const useAppStore = create<AppStore>((set, get) => ({
  initialized: false,
  activePage: "home",
  settings: null,
  presets: [],
  diagnostics: null,
  monitors: [],
  windows: [],
  audioDevices: [],
  audioLevel: { rms_db: -60, peak_db: -60, normalized: 0, clipping: false },
  browserExt: {
    connected: false,
    ws_port: 47821,
    active_tab_title: null,
    active_tab_url: null,
    streaming: false,
    bytes_received: 0,
  },
  recordingConfig: DEFAULT_CONFIG,
  recordingStatus: {
    state: "idle",
    session_id: null,
    elapsed_ms: 0,
    segment_count: 0,
    output_path: null,
    active_mode: null,
    mic_active: false,
    mic_muted: false,
    system_audio_active: false,
    system_muted: false,
    warning: null,
    error: null,
    controller_exclusion_note: null,
  },
  recordings: [],
  screenshots: [],
  mediaServerPort: 0,
  editorTargetPath: null,
  toasts: [],

  showToast: (kind, message) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, message }] }));
    setTimeout(() => {
      get().dismissToast(id);
    }, 5500);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  setPage: (page) => set({ activePage: page }),

  init: async () => {
    if (get().initialized) return;
    try {
      const [settings, presets, port, recStatus, extStatus] = await Promise.all([
        api.getSettings(),
        api.getPresets(),
        api.getMediaServerPort(),
        api.getRecordingStatus(),
        api.getBrowserExtensionStatus(),
      ]);

      set({
        initialized: true,
        settings,
        presets,
        mediaServerPort: port,
        recordingStatus: recStatus,
        browserExt: extStatus,
        recordingConfig: {
          ...DEFAULT_CONFIG,
          mode: settings.default_mode,
          resolution: settings.default_resolution,
          fps: settings.default_fps,
          format: settings.default_format,
          codec: settings.default_codec,
          quality: settings.default_quality,
          video_bitrate_kbps: null,
          hw_accel: settings.hw_accel,
          exclude_controller: settings.exclude_controller,
          output_dir: settings.default_recording_dir,
          cursor: settings.cursor,
          audio: {
            ...DEFAULT_CONFIG.audio,
            mode: settings.default_audio_mode,
            mic_device: settings.default_mic,
            system_device: settings.default_system_audio,
            audio_bitrate_kbps: settings.default_audio_bitrate_kbps,
          },
        },
      });

      // Listeners for real-time backend telemetry
      listen<RecordingStatus>("recording-status", (ev) => {
        set({ recordingStatus: ev.payload });
      });
      listen<string>("recording-error", (ev) => {
        get().showToast("error", ev.payload);
      });
      listen<MediaMetadata>("recording-finished", (ev) => {
        get().showToast("success", `Saved recording: ${ev.payload.filename}`);
        get().refreshLibrary();
      });
      listen<AudioLevelEvent>("audio-level", (ev) => {
        set({ audioLevel: ev.payload });
      });
      listen<BrowserExtensionStatus>("browser-extension-status", (ev) => {
        set({ browserExt: ev.payload });
      });
      listen<{ region: RegionRect; purpose: string }>("region-selected", (ev) => {
        if (ev.payload.purpose === "recording") {
          set((s) => ({
            recordingConfig: {
              ...s.recordingConfig,
              mode: "region",
              region: ev.payload.region,
            },
          }));
          get().showToast(
            "info",
            `Region updated: ${ev.payload.region.width}×${ev.payload.region.height}`
          );
        }
      });

      await Promise.all([
        get().refreshDevices(),
        get().refreshDiagnostics(),
        get().refreshLibrary(),
      ]);
    } catch (e) {
      get().showToast("error", `Initialization error: ${String(e)}`);
    }
  },

  refreshDevices: async () => {
    const [monitors, windows, audioDevices, browserExt] = await Promise.all([
      api.getMonitors(),
      api.getWindows(),
      api.getAudioDevices(),
      api.getBrowserExtensionStatus(),
    ]);
    set((s) => {
      const primaryMon = monitors.find((m) => m.is_primary) || monitors[0];
      const defMic =
        audioDevices.find((d) => d.kind === "microphone" && d.is_default) ||
        audioDevices.find((d) => d.kind === "microphone");
      const defSys =
        audioDevices.find((d) => d.kind === "system_monitor" && d.is_default) ||
        audioDevices.find((d) => d.kind === "system_monitor");
      return {
        monitors,
        windows,
        audioDevices,
        browserExt,
        recordingConfig: {
          ...s.recordingConfig,
          monitor_name: s.recordingConfig.monitor_name || primaryMon?.name || null,
          audio: {
            ...s.recordingConfig.audio,
            mic_device: s.recordingConfig.audio.mic_device || defMic?.id || null,
            system_device: s.recordingConfig.audio.system_device || defSys?.id || null,
          },
        },
      };
    });
  },

  refreshDiagnostics: async () => {
    const diagnostics = await api.getDiagnostics();
    set({ diagnostics });
  },

  refreshLibrary: async () => {
    const [recordings, screenshots] = await Promise.all([
      api.getRecordings(),
      api.getScreenshots(),
    ]);
    set({ recordings, screenshots });
  },

  updateSettings: async (settings) => {
    const saved = await api.updateSettings(settings);
    set((s) => ({
      settings: saved,
      recordingConfig: {
        ...s.recordingConfig,
        output_dir: saved.default_recording_dir,
        exclude_controller: saved.exclude_controller,
      },
    }));
    get().showToast("success", "Settings saved");
  },

  saveCustomPreset: async (preset) => {
    const presets = await api.savePreset(preset);
    set({ presets });
    get().showToast("success", `Preset "${preset.name}" saved`);
  },

  deleteCustomPreset: async (id) => {
    const presets = await api.deletePreset(id);
    set({ presets });
    get().showToast("info", "Preset deleted");
  },

  applyPreset: (preset) => {
    const v = preset.config;
    set((s) => ({
      recordingConfig: {
        ...s.recordingConfig,
        mode: v.mode,
        resolution: v.resolution,
        fps: v.fps,
        format: v.format,
        codec: v.codec,
        quality: v.quality,
        audio: {
          ...s.recordingConfig.audio,
          mode: v.audio_mode,
        },
        cursor: {
          ...s.recordingConfig.cursor,
          show_cursor: v.show_cursor,
          highlight_clicks: v.highlight_clicks,
        },
        gif: {
          ...s.recordingConfig.gif,
          fps: v.gif_fps ?? s.recordingConfig.gif.fps,
          max_width: v.gif_width ?? s.recordingConfig.gif.max_width,
        },
      },
    }));
    get().showToast("info", `Applied preset: ${preset.name}`);
  },

  patchRecordingConfig: (patch) =>
    set((s) => ({
      recordingConfig: { ...s.recordingConfig, ...patch },
    })),

  openInEditor: (path) => {
    set({ editorTargetPath: path, activePage: "editor" });
  },
}));

