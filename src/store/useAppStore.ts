import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import { api } from "../lib/tauri";
import type {
  AppSettings,
  AudioDeviceInfo,
  AudioLevelEvent,
  BrowserExtensionStatus,
  CameraDeviceInfo,
  DiagnosticsReport,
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

export type NavPage =
  | "dashboard"
  | "recordings"
  | "screenshots"
  | "settings";

export interface ToastMessage {
  id: number;
  kind: "info" | "success" | "warning" | "error";
  message: string;
}

const DEFAULT_CONFIG: RecordingConfig = {
  source_kind: "only_screen",
  camera_device: null,
  camera_pip_position: "bottom_right",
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
  theme: "dark" | "light";
  settings: AppSettings | null;
  presets: RecordingPreset[];
  diagnostics: DiagnosticsReport | null;
  monitors: MonitorInfo[];
  cameras: CameraDeviceInfo[];
  windows: WindowInfo[];
  audioDevices: AudioDeviceInfo[];
  audioLevel: AudioLevelEvent;
  shortcutStatuses: ShortcutBindingStatus[];
  browserExt: BrowserExtensionStatus;
  recordingConfig: RecordingConfig;
  recordingStatus: RecordingStatus;
  lastFinishedRecording: MediaMetadata | null;
  recordings: MediaMetadata[];
  screenshots: ScreenshotEntry[];
  mediaServerPort: number;
  toasts: ToastMessage[];

  init: () => Promise<void>;
  setPage: (page: NavPage) => void;
  toggleTheme: () => Promise<void>;
  clearFinishedRecording: () => void;
  showToast: (kind: ToastMessage["kind"], message: string) => void;
  dismissToast: (id: number) => void;
  refreshDevices: () => Promise<void>;
  refreshDiagnostics: () => Promise<void>;
  refreshLibrary: () => Promise<void>;
  updateSettings: (settings: AppSettings) => Promise<void>;
  applyShortcuts: (shortcuts: ShortcutSettings) => Promise<ShortcutBindingStatus[]>;
  resetShortcuts: () => Promise<void>;
  saveCustomPreset: (preset: RecordingPreset) => Promise<void>;
  deleteCustomPreset: (id: string) => Promise<void>;
  applyPreset: (preset: RecordingPreset) => void;
  patchRecordingConfig: (patch: Partial<RecordingConfig>) => void;
  openInEditor: (path: string | null) => Promise<void>;
}

export const useAppStore = create<AppStore>((set, get) => ({
  initialized: false,
  activePage: "dashboard",
  theme: "dark",
  settings: null,
  presets: [],
  diagnostics: null,
  monitors: [],
  cameras: [],
  windows: [],
  audioDevices: [],
  audioLevel: { rms_db: -60, peak_db: -60, normalized: 0, clipping: false },
  shortcutStatuses: [],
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
  lastFinishedRecording: null,
  recordings: [],
  screenshots: [],
  mediaServerPort: 0,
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

  clearFinishedRecording: () => set({ lastFinishedRecording: null }),

  toggleTheme: async () => {
    const next = get().theme === "dark" ? "light" : "dark";
    set({ theme: next });
    const s = get().settings;
    if (s) {
      const updated = { ...s, theme: next };
      await api.updateSettings(updated).catch(() => {});
      set({ settings: updated });
    }
  },

  init: async () => {
    if (get().initialized) return;
    try {
      const [settings, presets, port, recStatus, extStatus, scStatuses] =
        await Promise.all([
          api.getSettings(),
          api.getPresets(),
          api.getMediaServerPort(),
          api.getRecordingStatus(),
          api.getBrowserExtensionStatus(),
          api.getShortcutStatuses(),
        ]);

      set({
        initialized: true,
        settings,
        theme: settings.theme === "light" ? "light" : "dark",
        presets,
        mediaServerPort: port,
        recordingStatus: recStatus,
        browserExt: extStatus,
        shortcutStatuses: scStatuses,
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

      listen<RecordingStatus>("recording-status", (ev) => {
        set({ recordingStatus: ev.payload });
      });
      listen<string>("recording-error", (ev) => {
        get().showToast("error", ev.payload);
      });
      // IMPORTANT: NEVER auto-open the editor or library when recording finishes.
      // Store completion metadata to render an unobtrusive completion notification with explicit actions.
      listen<MediaMetadata>("recording-finished", (ev) => {
        set({ lastFinishedRecording: ev.payload });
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

      await get().refreshDevices();
    } catch (e) {
      get().showToast("error", `Initialization error: ${String(e)}`);
    }
  },

  refreshDevices: async () => {
    const [monitors, cameras, windows, audioDevices, browserExt] =
      await Promise.all([
        api.getMonitors(),
        api.getCameras(),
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
        cameras,
        windows,
        audioDevices,
        browserExt,
        recordingConfig: {
          ...s.recordingConfig,
          monitor_name: s.recordingConfig.monitor_name || primaryMon?.name || null,
          camera_device: s.recordingConfig.camera_device || cameras[0]?.path || null,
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
      theme: saved.theme === "light" ? "light" : "dark",
      recordingConfig: {
        ...s.recordingConfig,
        output_dir: saved.default_recording_dir,
        exclude_controller: saved.exclude_controller,
      },
    }));
    get().showToast("success", "Settings saved");
  },

  applyShortcuts: async (shortcuts) => {
    const statuses = await api.applyShortcuts(shortcuts);
    set((s) => ({
      shortcutStatuses: statuses,
      settings: s.settings ? { ...s.settings, shortcuts } : s.settings,
    }));
    get().showToast("success", "Keyboard shortcuts updated");
    return statuses;
  },

  resetShortcuts: async () => {
    const [defaults, statuses] = await api.resetShortcuts();
    set((s) => ({
      shortcutStatuses: statuses,
      settings: s.settings ? { ...s.settings, shortcuts: defaults } : s.settings,
    }));
    get().showToast("info", "Shortcuts reset to defaults");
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

  openInEditor: async (path) => {
    await api.openEditorWindow(path);
  },
}));
