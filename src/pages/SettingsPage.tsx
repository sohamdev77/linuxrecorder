import { useState } from "react";
import { open as openDirDialog } from "@tauri-apps/plugin-dialog";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Folder,
  RefreshCw,
  Save,
  Trash2,
  XCircle,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { api, formatBytes } from "../lib/tauri";
import type {
  AppSettings,
  AudioTrackMode,
  CaptureMode,
  HardwareAccel,
  OutputFormat,
  QualityPreset,
  VideoCodec,
} from "../types";

export function SettingsPage() {
  const {
    settings,
    updateSettings,
    diagnostics,
    refreshDiagnostics,
    audioDevices,
    presets,
    deleteCustomPreset,
    showToast,
  } = useAppStore();

  const [tab, setTab] = useState<
    "general" | "recording" | "audio" | "cursor" | "advanced" | "diagnostics"
  >("general");
  const [draft, setDraft] = useState<AppSettings | null>(settings);
  const [micTestMsg, setMicTestMsg] = useState<string | null>(null);

  if (!draft) return null;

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
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">
            Settings & Diagnostics
          </h1>
          <p className="text-xs text-slate-400">
            Configure defaults, hotkeys, FFmpeg acceleration, and verify Linux
            subsystem health
          </p>
        </div>

        <button
          onClick={handleSave}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 font-semibold text-xs"
        >
          <Save className="w-4 h-4" />
          Save Settings
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-2 text-xs">
        {(
          [
            ["general", "General"],
            ["recording", "Recording"],
            ["audio", "Audio"],
            ["cursor", "Cursor"],
            ["advanced", "Advanced"],
            ["diagnostics", "System Diagnostics"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-xl font-medium transition-colors ${
              tab === id
                ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "general" && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-4 text-xs">
            <h2 className="text-sm font-semibold text-white">
              Directories & Startup
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-slate-400 mb-1">
                  Default Recording Directory
                </label>
                <div className="flex gap-2">
                  <input
                    value={draft.default_recording_dir}
                    onChange={(e) =>
                      patch({ default_recording_dir: e.target.value })
                    }
                    className="flex-1 bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
                  />
                  <button
                    onClick={() => pickDirectory("default_recording_dir")}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <Folder className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">
                  Default Screenshot Directory
                </label>
                <div className="flex gap-2">
                  <input
                    value={draft.default_screenshot_dir}
                    onChange={(e) =>
                      patch({ default_screenshot_dir: e.target.value })
                    }
                    className="flex-1 bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
                  />
                  <button
                    onClick={() => pickDirectory("default_screenshot_dir")}
                    className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
                  >
                    <Folder className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              {(
                [
                  ["launch_on_startup", "Launch on Login"],
                  ["minimize_to_tray", "Minimize to System Tray"],
                  ["show_notifications", "Desktop Notifications"],
                ] as const
              ).map(([k, label]) => (
                <label
                  key={k}
                  className="flex items-center justify-between p-3 rounded-xl bg-[#0e1118] border border-slate-800 cursor-pointer"
                >
                  <span className="text-slate-200">{label}</span>
                  <input
                    type="checkbox"
                    checked={draft[k]}
                    onChange={(e) => patch({ [k]: e.target.checked })}
                    className="accent-cyan-400 w-4 h-4"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-white">
              Keyboard Shortcuts
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {(
                [
                  ["start_stop", "Start / Stop"],
                  ["pause_resume", "Pause / Resume"],
                  ["screenshot_fullscreen", "Full Screenshot"],
                  ["screenshot_region", "Region Screenshot"],
                ] as const
              ).map(([k, label]) => (
                <div key={k}>
                  <label className="block text-slate-400 mb-1">{label}</label>
                  <input
                    value={draft.shortcuts[k]}
                    onChange={(e) =>
                      patch({
                        shortcuts: { ...draft.shortcuts, [k]: e.target.value },
                      })
                    }
                    className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 font-mono text-cyan-300"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Custom Presets Management */}
          <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold text-white">
              Custom Presets
            </h2>
            {presets.filter((p) => !p.builtin).length === 0 ? (
              <p className="text-slate-500">
                No custom presets saved yet. Save one from the Recorder page.
              </p>
            ) : (
              <div className="space-y-2">
                {presets
                  .filter((p) => !p.builtin)
                  .map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-[#0e1118] border border-slate-800"
                    >
                      <span className="text-slate-200 font-medium">
                        {p.name}
                      </span>
                      <button
                        onClick={() => deleteCustomPreset(p.id)}
                        className="text-rose-400 hover:text-rose-300"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "recording" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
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
        </div>
      )}

      {tab === "audio" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">
              Default Microphone
            </label>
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
              Default System Audio Source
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
              Default Track Preference
            </label>
            <select
              value={draft.default_audio_mode}
              onChange={(e) =>
                patch({ default_audio_mode: e.target.value as AudioTrackMode })
              }
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2"
            >
              <option value="mixed">Mic + System Mixed</option>
              <option value="separate_tracks">Separate Audio Tracks</option>
              <option value="mic_only">Microphone Only</option>
              <option value="system_only">System Audio Only</option>
              <option value="none">No Audio</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">
              Audio Bitrate (kbps)
            </label>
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
        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 grid grid-cols-2 gap-3 text-xs">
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
              className="flex items-center justify-between p-3 rounded-xl bg-[#0e1118] border border-slate-800"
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
                className="accent-cyan-400 w-4 h-4"
              />
            </label>
          ))}
        </div>
      )}

      {tab === "advanced" && (
        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-4 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-slate-400 mb-1">
                Hardware Acceleration
              </label>
              <select
                value={draft.hw_accel}
                onChange={(e) =>
                  patch({ hw_accel: e.target.value as HardwareAccel })
                }
                className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 uppercase"
              >
                <option value="auto">Auto</option>
                <option value="none">CPU Software</option>
                <option value="nvenc">NVENC</option>
                <option value="vaapi">VAAPI</option>
                <option value="qsv">QSV</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">FFmpeg Path</label>
              <input
                value={draft.ffmpeg_path}
                onChange={(e) => patch({ ffmpeg_path: e.target.value })}
                className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">FFprobe Path</label>
              <input
                value={draft.ffprobe_path}
                onChange={(e) => patch({ ffprobe_path: e.target.value })}
                className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 font-mono"
              />
            </div>
          </div>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[#0e1118] border border-slate-800">
            <span>Enable Verbose Debug Logging</span>
            <input
              type="checkbox"
              checked={draft.debug_logging}
              onChange={(e) => patch({ debug_logging: e.target.checked })}
              className="accent-cyan-400 w-4 h-4"
            />
          </label>
        </div>
      )}

      {tab === "diagnostics" && diagnostics && (
        <div className="space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Activity className="w-4 h-4 text-cyan-400" />
              Linux System & Multimedia Diagnostics
            </div>
            <button
              onClick={runSelfChecks}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 font-medium"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Run Diagnostics & Mic Check
            </button>
          </div>

          {micTestMsg && (
            <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/30 p-3 text-cyan-200">
              {micTestMsg}
            </div>
          )}

          {diagnostics.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 space-y-1">
              {diagnostics.warnings.map((w, i) => (
                <div
                  key={i}
                  className="flex items-center gap-2 text-amber-200"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-4 space-y-2.5">
              <div className="font-semibold text-slate-200">Environment</div>
              <div className="grid grid-cols-2 gap-y-1.5">
                <span className="text-slate-400">Distribution</span>
                <span className="text-slate-100">{diagnostics.distro}</span>
                <span className="text-slate-400">Kernel</span>
                <span className="text-slate-100 font-mono">
                  {diagnostics.kernel}
                </span>
                <span className="text-slate-400">Desktop Environment</span>
                <span className="text-slate-100">{diagnostics.desktop_env}</span>
                <span className="text-slate-400">Display Server</span>
                <span className="text-cyan-300 font-semibold uppercase">
                  {diagnostics.display_server}
                </span>
                <span className="text-slate-400">Free Storage</span>
                <span className="text-slate-100">
                  {formatBytes(diagnostics.storage_free_bytes)} /{" "}
                  {formatBytes(diagnostics.storage_total_bytes)}
                </span>
              </div>
            </div>

            <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-4 space-y-2">
              <div className="font-semibold text-slate-200">
                Subsystems & Portals
              </div>
              {(
                [
                  [
                    "PipeWire",
                    diagnostics.pipewire_running,
                    diagnostics.pipewire_version || "Not running",
                  ],
                  [
                    "PulseAudio / PipeWire-Pulse",
                    diagnostics.pulse_available,
                    diagnostics.pulse_available ? "Available" : "Unavailable",
                  ],
                  [
                    "GStreamer pipewiresrc",
                    diagnostics.gstreamer_pipewire,
                    diagnostics.gstreamer_pipewire ? "Installed" : "Missing",
                  ],
                  [
                    "FFmpeg",
                    diagnostics.ffmpeg_installed,
                    diagnostics.ffmpeg_version || "Not found",
                  ],
                  [
                    "XDG ScreenCast Portal",
                    diagnostics.portal_screencast_available,
                    `Cursor modes: ${diagnostics.portal_cursor_modes}`,
                  ],
                ] as const
              ).map(([name, ok, detail]) => (
                <div
                  key={name}
                  className="flex items-center justify-between py-1 border-b border-slate-800/60 last:border-0"
                >
                  <span className="flex items-center gap-2 text-slate-200">
                    {ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-400" />
                    )}
                    {name}
                  </span>
                  <span className="text-slate-400 truncate max-w-[220px]">
                    {detail}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Hardware & Software Encoders */}
          <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-4 space-y-2">
            <div className="font-semibold text-slate-200">
              Probed FFmpeg Encoders (Hardware Encoders Live-Tested)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {diagnostics.encoders.map((enc) => (
                <div
                  key={enc.name}
                  className="p-2.5 rounded-xl bg-[#0e1118] border border-slate-800 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-mono text-slate-100">{enc.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {enc.codec} · {enc.backend}
                    </div>
                  </div>
                  <span
                    title={enc.note}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      enc.verified
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {enc.verified ? "READY" : "UNAVAILABLE"}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {diagnostics.capabilities_notes.length > 0 && (
            <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-4 space-y-1.5">
              <div className="font-semibold text-slate-200">
                Compositor & Capability Notes
              </div>
              {diagnostics.capabilities_notes.map((n, i) => (
                <p key={i} className="text-slate-400">
                  • {n}
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

