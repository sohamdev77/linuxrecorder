import { useEffect, useState } from "react";
import { open as openDirDialog } from "@tauri-apps/plugin-dialog";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Folder,
  Keyboard,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  XCircle,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { api, formatBytes } from "../lib/tauri";
import { LogoMark } from "../components/LogoMark";
import type {
  AppSettings,
  AudioTrackMode,
  CaptureMode,
  HardwareAccel,
  OutputFormat,
  QualityPreset,
  ShortcutSettings,
  VideoCodec,
} from "../types";

type SettingsTab =
  | "general"
  | "recording"
  | "audio"
  | "cursor"
  | "shortcuts"
  | "storage"
  | "performance"
  | "advanced"
  | "about";

const TABS: [SettingsTab, string][] = [
  ["general", "1. General"],
  ["recording", "2. Recording"],
  ["audio", "3. Audio"],
  ["cursor", "4. Cursor"],
  ["shortcuts", "5. Keyboard Shortcuts"],
  ["storage", "6. Storage"],
  ["performance", "7. Performance"],
  ["advanced", "8. Advanced & Diagnostics"],
  ["about", "9. About"],
];

export function SettingsPage() {
  const {
    settings,
    updateSettings,
    diagnostics,
    refreshDiagnostics,
    audioDevices,
    presets,
    deleteCustomPreset,
    shortcutStatuses,
    applyShortcuts,
    resetShortcuts,
    showToast,
  } = useAppStore();

  const [tab, setTab] = useState<SettingsTab>("general");
  const [draft, setDraft] = useState<AppSettings | null>(settings);
  const [scDraft, setScDraft] = useState<ShortcutSettings | null>(
    settings?.shortcuts ?? null
  );
  const [capturingKeyFor, setCapturingKeyFor] = useState<
    keyof ShortcutSettings | null
  >(null);
  const [scError, setScError] = useState<string | null>(null);
  const [micTestMsg, setMicTestMsg] = useState<string | null>(null);

  useEffect(() => {
    if (settings) {
      setDraft(settings);
      setScDraft(settings.shortcuts);
    }
  }, [settings]);

  if (!draft || !scDraft) return null;

  const patch = (p: Partial<AppSettings>) => setDraft({ ...draft, ...p });

  const pickDirectory = async (
    field: "default_recording_dir" | "default_screenshot_dir"
  ) => {
    const dir = await openDirDialog({ directory: true, multiple: false });
    if (typeof dir === "string") {
      patch({ [field]: dir });
    }
  };

  const handleSave = async () => {
    try {
      await updateSettings(draft);
    } catch (e) {
      showToast("error", String(e));
    }
  };

  const handleApplyShortcuts = async () => {
    setScError(null);
    try {
      await applyShortcuts(scDraft);
    } catch (e) {
      setScError(String(e));
      showToast("error", String(e));
    }
  };

  const handleKeyCapture = (
    field: keyof ShortcutSettings,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (capturingKeyFor !== field) return;
    e.preventDefault();
    const parts: string[] = [];
    if (e.ctrlKey) parts.push("Ctrl");
    if (e.altKey) parts.push("Alt");
    if (e.shiftKey) parts.push("Shift");
    if (e.metaKey) parts.push("Super");
    const k = e.key;
    if (!["Control", "Alt", "Shift", "Meta"].includes(k)) {
      const normalized =
        k === "Enter"
          ? "Enter"
          : k.length === 1
            ? k.toUpperCase()
            : k;
      parts.push(normalized);
      setScDraft({ ...scDraft, [field]: parts.join("+") });
      setCapturingKeyFor(null);
    }
  };

  const runSelfChecks = async () => {
    setMicTestMsg("Running diagnostics & microphone probe…");
    await refreshDiagnostics();
    try {
      const mic = await api.testMicrophone(draft.default_mic, 1.0);
      setMicTestMsg(
        `Diagnostics refreshed. Microphone responded cleanly (RMS ${mic.rms_db.toFixed(1)} dBFS).`
      );
    } catch (e) {
      setMicTestMsg(`Diagnostics refreshed. Microphone note: ${String(e)}`);
    }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold">Settings</h1>
          <p className="text-xs text-slate-400">
            Configure recording, audio, global shortcuts, storage, and Linux
            diagnostics
          </p>
        </div>
        <button
          onClick={handleSave}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs"
        >
          <Save className="w-4 h-4" />
          Save Settings
        </button>
      </div>

      {/* 9 Settings Sections */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-2 text-xs">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            onClick={() => {
              setTab(id);
              if (id === "advanced" || id === "storage") {
                refreshDiagnostics();
              }
            }}
            className={`px-3 py-1.5 rounded-xl font-medium transition-colors ${
              tab === id
                ? "bg-sky-500/15 text-sky-400 border border-sky-500/30"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/40"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "general" && (
        <div className="space-y-4 text-xs">
          <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 space-y-3 text-slate-100">
            <h2 className="text-sm font-semibold">General Behavior</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(
                [
                  ["launch_on_startup", "Launch on Login"],
                  ["minimize_to_tray", "Minimize to System Tray"],
                  ["show_notifications", "Completion Notifications"],
                ] as const
              ).map(([k, label]) => (
                <label
                  key={k}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#0e1118] border border-slate-800 cursor-pointer"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={draft[k]}
                    onChange={(e) => patch({ [k]: e.target.checked })}
                    className="accent-sky-400 w-4 h-4"
                  />
                </label>
              ))}
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Theme</label>
              <select
                value={draft.theme}
                onChange={(e) => patch({ theme: e.target.value })}
                className="bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
              >
                <option value="dark">Dark (Graphite)</option>
                <option value="light">Light (Clean)</option>
              </select>
            </div>
          </div>

          <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 space-y-3 text-slate-100">
            <h2 className="text-sm font-semibold">Custom Presets</h2>
            {presets.filter((p) => !p.builtin).length === 0 ? (
              <p className="text-slate-400">No custom presets saved.</p>
            ) : (
              presets
                .filter((p) => !p.builtin)
                .map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-2.5 rounded-xl bg-[#0e1118] border border-slate-800"
                  >
                    <span>{p.name}</span>
                    <button
                      onClick={() => deleteCustomPreset(p.id)}
                      className="text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))
            )}
          </div>
        </div>
      )}

      {tab === "recording" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-100">
          <div>
            <label className="block text-slate-400 mb-1">Default Mode</label>
            <select
              value={draft.default_mode}
              onChange={(e) =>
                patch({ default_mode: e.target.value as CaptureMode })
              }
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
            >
              <option value="fullscreen">Full Screen</option>
              <option value="window">Window</option>
              <option value="browser_window">Browser Window</option>
              <option value="region">Custom Region</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Default Format</label>
            <select
              value={draft.default_format}
              onChange={(e) =>
                patch({ default_format: e.target.value as OutputFormat })
              }
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 uppercase"
            >
              {["mp4", "mkv", "webm", "mov", "gif", "avi"].map((f) => (
                <option key={f} value={f}>
                  {f.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Default Codec</label>
            <select
              value={draft.default_codec}
              onChange={(e) =>
                patch({ default_codec: e.target.value as VideoCodec })
              }
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 uppercase"
            >
              {["h264", "h265", "av1", "vp9", "vp8"].map((c) => (
                <option key={c} value={c}>
                  {c.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Resolution</label>
            <select
              value={draft.default_resolution}
              onChange={(e) => patch({ default_resolution: e.target.value })}
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
            >
              <option value="native">Native</option>
              <option value="1920x1080">1080p</option>
              <option value="1280x720">720p</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Default FPS</label>
            <select
              value={draft.default_fps}
              onChange={(e) => patch({ default_fps: Number(e.target.value) })}
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
            >
              {[24, 30, 48, 60, 120].map((f) => (
                <option key={f} value={f}>
                  {f} FPS
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Quality</label>
            <select
              value={draft.default_quality}
              onChange={(e) =>
                patch({ default_quality: e.target.value as QualityPreset })
              }
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 capitalize"
            >
              {["lossless", "high", "balanced", "compact"].map((q) => (
                <option key={q} value={q}>
                  {q}
                </option>
              ))}
            </select>
          </div>
          <label className="md:col-span-3 flex items-center justify-between p-3 rounded-xl bg-[#0e1118] border border-slate-800 cursor-pointer">
            <span>Exclude Floating Recording Controller from Captured Video</span>
            <input
              type="checkbox"
              checked={draft.exclude_controller}
              onChange={(e) => patch({ exclude_controller: e.target.checked })}
              className="accent-sky-400 w-4 h-4"
            />
          </label>
        </div>
      )}

      {tab === "audio" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-100">
          <div>
            <label className="block text-slate-400 mb-1">Default Microphone</label>
            <select
              value={draft.default_mic || ""}
              onChange={(e) => patch({ default_mic: e.target.value || null })}
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
            >
              <option value="">System Default</option>
              {audioDevices
                .filter((d) => d.kind === "microphone")
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.description}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">
              Default System Audio Monitor
            </label>
            <select
              value={draft.default_system_audio || ""}
              onChange={(e) =>
                patch({ default_system_audio: e.target.value || null })
              }
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
            >
              <option value="">System Default Monitor</option>
              {audioDevices
                .filter((d) => d.kind === "system_monitor")
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.description}
                  </option>
                ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">
              Default Audio Routing
            </label>
            <select
              value={draft.default_audio_mode}
              onChange={(e) =>
                patch({ default_audio_mode: e.target.value as AudioTrackMode })
              }
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
            >
              <option value="mixed">System + Microphone (Mixed)</option>
              <option value="separate_tracks">Separate Audio Tracks</option>
              <option value="mic_only">Microphone Only</option>
              <option value="system_only">System Audio Only</option>
              <option value="none">None</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Audio Bitrate</label>
            <select
              value={draft.default_audio_bitrate_kbps}
              onChange={(e) =>
                patch({ default_audio_bitrate_kbps: Number(e.target.value) })
              }
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
            >
              {[128, 192, 256, 320].map((b) => (
                <option key={b} value={b}>
                  {b} kbps
                </option>
              ))}
            </select>
          </div>
        </div>
      )}

      {tab === "cursor" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 grid grid-cols-2 gap-3 text-xs text-slate-100">
          {(
            [
              ["show_cursor", "Show Mouse Cursor"],
              ["show_clicks", "Show Mouse Clicks"],
              ["highlight_clicks", "Highlight Clicks"],
              ["spotlight", "Cursor Spotlight"],
              ["click_animation", "Click Animation"],
            ] as const
          ).map(([k, label]) => (
            <label
              key={k}
              className="flex items-center justify-between p-3 rounded-xl bg-[#0e1118] border border-slate-800 cursor-pointer"
            >
              <span>{label}</span>
              <input
                type="checkbox"
                checked={draft.cursor[k]}
                onChange={(e) =>
                  patch({
                    cursor: { ...draft.cursor, [k]: e.target.checked },
                  })
                }
                className="accent-sky-400 w-4 h-4"
              />
            </label>
          ))}
        </div>
      )}

      {tab === "shortcuts" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 space-y-4 text-xs text-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-sky-400" />
              <span className="text-sm font-semibold">
                Global Keyboard Shortcuts
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => resetShortcuts()}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Defaults
              </button>
              <button
                onClick={handleApplyShortcuts}
                className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
              >
                Apply Shortcuts
              </button>
            </div>
          </div>

          {scError && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 p-3 text-rose-200">
              {scError}
            </div>
          )}

          <div className="space-y-2.5">
            {(
              [
                ["toggle_controller", "Show / Hide Floating Controller"],
                ["start_recording", "Start Recording"],
                ["pause_resume", "Pause / Resume Recording"],
                ["stop_recording", "Stop Recording"],
                ["take_screenshot", "Take Full-Screen Screenshot"],
              ] as [keyof ShortcutSettings, string][]
            ).map(([field, label]) => {
              const status = shortcutStatuses.find((s) => s.id === field);
              const capturing = capturingKeyFor === field;
              return (
                <div
                  key={field}
                  className="p-3 rounded-xl bg-[#0e1118] border border-slate-800 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-semibold text-slate-200">{label}</div>
                    {status && (
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {status.backend}: {status.note}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      value={capturing ? "Press keys…" : scDraft[field]}
                      onChange={(e) =>
                        setScDraft({ ...scDraft, [field]: e.target.value })
                      }
                      onKeyDown={(e) => handleKeyCapture(field, e)}
                      className="w-44 bg-[#141821] border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-sky-300 text-center"
                    />
                    <button
                      onClick={() =>
                        setCapturingKeyFor(capturing ? null : field)
                      }
                      className={`px-2.5 py-1.5 rounded-lg border ${
                        capturing
                          ? "bg-amber-500/20 border-amber-400 text-amber-300"
                          : "bg-slate-800 border-slate-700 text-slate-300"
                      }`}
                    >
                      {capturing ? "Cancel" : "Record Key"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "storage" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 space-y-4 text-xs text-slate-100">
          <h2 className="text-sm font-semibold">Storage Locations & Space</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-400 mb-1">
                Default Recording Folder
              </label>
              <div className="flex gap-2">
                <input
                  value={draft.default_recording_dir}
                  onChange={(e) =>
                    patch({ default_recording_dir: e.target.value })
                  }
                  className="flex-1 bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
                />
                <button
                  onClick={() => pickDirectory("default_recording_dir")}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700"
                >
                  <Folder className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">
                Default Screenshot Folder
              </label>
              <div className="flex gap-2">
                <input
                  value={draft.default_screenshot_dir}
                  onChange={(e) =>
                    patch({ default_screenshot_dir: e.target.value })
                  }
                  className="flex-1 bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
                />
                <button
                  onClick={() => pickDirectory("default_screenshot_dir")}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700"
                >
                  <Folder className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {diagnostics && (
            <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-4 space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-300 font-medium">
                  {formatBytes(diagnostics.storage_free_bytes)} available
                </span>
                <span className="text-slate-400">
                  Total {formatBytes(diagnostics.storage_total_bytes)}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-900 overflow-hidden">
                <div
                  className="h-full bg-sky-500"
                  style={{
                    width: `${
                      diagnostics.storage_total_bytes > 0
                        ? Math.round(
                            ((diagnostics.storage_total_bytes -
                              diagnostics.storage_free_bytes) /
                              diagnostics.storage_total_bytes) *
                              100
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "performance" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 space-y-4 text-xs text-slate-100">
          <h2 className="text-sm font-semibold">Performance Engineering</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-400 mb-1">
                Hardware Encoding Acceleration
              </label>
              <select
                value={draft.hw_accel}
                onChange={(e) =>
                  patch({ hw_accel: e.target.value as HardwareAccel })
                }
                className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 uppercase"
              >
                <option value="auto">Auto (NVENC / VA-API / QSV)</option>
                <option value="none">Software CPU (libx264 / libx265)</option>
                <option value="nvenc">NVIDIA NVENC</option>
                <option value="vaapi">VA-API (Intel/AMD)</option>
                <option value="qsv">Intel QuickSync (QSV)</option>
              </select>
            </div>
            <label className="flex items-center justify-between p-3 rounded-xl bg-[#0e1118] border border-slate-800 cursor-pointer">
              <span>Low-Overhead Mode (Zero idle polling, stop meter on record)</span>
              <input
                type="checkbox"
                checked={draft.low_overhead_mode}
                onChange={(e) => patch({ low_overhead_mode: e.target.checked })}
                className="accent-sky-400 w-4 h-4"
              />
            </label>
          </div>
          <p className="text-slate-400 leading-relaxed">
            Linux Recorder runs capture and encoding in native Rust/PipeWire/FFmpeg
            processes completely independent of React UI rendering, sleeps with
            zero background polling while idle, and streams preview playback via
            HTTP Byte-Range requests instead of loading videos into RAM.
          </p>
        </div>
      )}

      {tab === "advanced" && (
        <div className="space-y-4 text-xs text-slate-100">
          <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-400 mb-1">FFmpeg Binary</label>
                <input
                  value={draft.ffmpeg_path}
                  onChange={(e) => patch({ ffmpeg_path: e.target.value })}
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">FFprobe Binary</label>
                <input
                  value={draft.ffprobe_path}
                  onChange={(e) => patch({ ffprobe_path: e.target.value })}
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 font-mono"
                />
              </div>
            </div>
            <label className="flex items-center justify-between p-3 rounded-xl bg-[#0e1118] border border-slate-800 cursor-pointer">
              <span>Verbose Debug Logging</span>
              <input
                type="checkbox"
                checked={draft.debug_logging}
                onChange={(e) => patch({ debug_logging: e.target.checked })}
                className="accent-sky-400 w-4 h-4"
              />
            </label>
          </div>

          {diagnostics && (
            <div className="rounded-2xl bg-[#141821] border border-slate-800 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-sm font-semibold">
                  <Activity className="w-4 h-4 text-sky-400" />
                  System Diagnostics
                </span>
                <button
                  onClick={runSelfChecks}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-300"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Run Diagnostics & Mic Check
                </button>
              </div>
              {micTestMsg && (
                <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 p-2.5 text-sky-200">
                  {micTestMsg}
                </div>
              )}
              {diagnostics.warnings.map((w, i) => (
                <div
                  key={i}
                  className="flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/30 p-2.5 text-amber-200"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {w}
                </div>
              ))}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  ["Distro", diagnostics.distro],
                  ["Kernel", diagnostics.kernel],
                  ["Session", diagnostics.display_server.toUpperCase()],
                  ["PipeWire", diagnostics.pipewire_running ? "Running" : "No"],
                ].map(([k, v]) => (
                  <div
                    key={k}
                    className="p-2.5 rounded-xl bg-[#0e1118] border border-slate-800"
                  >
                    <div className="text-[10px] text-slate-400 uppercase">{k}</div>
                    <div className="font-medium truncate mt-0.5">{v}</div>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {diagnostics.encoders.map((enc) => (
                  <div
                    key={enc.name}
                    className="p-2 rounded-xl bg-[#0e1118] border border-slate-800 flex items-center justify-between"
                  >
                    <span className="font-mono">{enc.name}</span>
                    {enc.verified ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-slate-500" />
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "about" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800 p-6 space-y-4 text-xs text-slate-200">
          <div className="flex items-center gap-3">
            <LogoMark size={44} />
            <div>
              <h2 className="text-lg font-bold">Linux Recorder</h2>
              <p className="text-slate-400">
                Version 1.0.0 · MIT License · Linux-Only Native Screen Recorder
                & Editor
              </p>
            </div>
          </div>
          <p className="text-slate-400 leading-relaxed">
            Built with Rust, Tauri 2, PipeWire, XDG Desktop Portal, X11, and
            FFmpeg. Engineered for low overhead, accurate microphone and system
            audio synchronization, isolated controller exclusion, and
            non-destructive editing.
          </p>
          <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-4 space-y-1.5">
            <div className="font-semibold text-sky-300">
              Use Linux Recorder Responsibly
            </div>
            <p className="text-slate-400">
              Always obtain consent before recording other people, respect
              privacy and confidential information, follow workplace and
              educational policies, and comply with applicable copyright and
              recording laws in your jurisdiction.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
