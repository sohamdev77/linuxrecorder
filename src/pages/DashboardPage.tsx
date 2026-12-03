import { useEffect, useState } from "react";
import {
  AppWindow,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Crop,
  Disc,
  FolderOpen,
  Globe,
  Mic,
  MicOff,
  Monitor,
  MousePointer,
  Pause,
  Play,
  RefreshCw,
  Scissors,
  Sliders,
  Square,
  Video,
  Volume2,
  VolumeOff,
  VolumeX,
  X,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { api, formatBytes, formatDuration } from "../lib/tauri";
import { AudioMeterBar } from "../components/AudioMeterBar";
import type {
  AudioTrackMode,
  CaptureMode,
  OutputFormat,
  QualityPreset,
  SourceTargetKind,
  VideoCodec,
} from "../types";

export function DashboardPage() {
  const {
    theme,
    recordingConfig,
    patchRecordingConfig,
    recordingStatus,
    lastFinishedRecording,
    clearFinishedRecording,
    monitors,
    cameras,
    windows,
    audioDevices,
    browserExt,
    presets,
    applyPreset,
    refreshDevices,
    openInEditor,
    setPage,
    showToast,
  } = useAppStore();

  const isLight = theme === "light";
  const isRec = recordingStatus.state === "recording";
  const isPaused = recordingStatus.state === "paused";
  const isBusy = isRec || isPaused || recordingStatus.state === "finalizing";

  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [testingMic, setTestingMic] = useState(false);
  const [micTestMsg, setMicTestMsg] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const mics = audioDevices.filter((d) => d.kind === "microphone");
  const sysMonitors = audioDevices.filter((d) => d.kind === "system_monitor");
  const browserWindows = windows.filter((w) => w.is_browser);

  // Only stream live audio meter when Mic is active and NOT currently recording
  const micEnabled =
    recordingConfig.audio.mode === "mic_only" ||
    recordingConfig.audio.mode === "mixed" ||
    recordingConfig.audio.mode === "separate_tracks";
  const sysEnabled =
    recordingConfig.audio.mode === "system_only" ||
    recordingConfig.audio.mode === "mixed" ||
    recordingConfig.audio.mode === "separate_tracks";

  useEffect(() => {
    if (micEnabled && !isBusy) {
      api
        .startAudioMeter(
          recordingConfig.audio.mic_device,
          recordingConfig.audio.mic_gain
        )
        .catch(() => {});
    } else {
      api.stopAudioMeter().catch(() => {});
    }
    return () => {
      api.stopAudioMeter().catch(() => {});
    };
  }, [micEnabled, isBusy, recordingConfig.audio.mic_device]);

  const handleStart = async () => {
    setStarting(true);
    try {
      await api.startRecording(recordingConfig);
    } catch (e) {
      showToast("error", String(e));
    } finally {
      setStarting(false);
    }
  };

  const handleMicTest = async () => {
    setTestingMic(true);
    setMicTestMsg("Recording 2s sample & playing back…");
    try {
      const res = await api.testMicrophone(
        recordingConfig.audio.mic_device,
        recordingConfig.audio.mic_gain
      );
      setMicTestMsg(
        `Mic OK · RMS ${res.rms_db.toFixed(1)} dBFS · Peak ${res.peak_db.toFixed(1)} dBFS`
      );
    } catch (e) {
      setMicTestMsg(`Mic failed: ${String(e)}`);
      showToast("error", String(e));
    } finally {
      setTestingMic(false);
    }
  };

  const setAudioOption = (
    opt: "none" | "mic" | "both" | "system"
  ) => {
    const modeMap: Record<typeof opt, AudioTrackMode> = {
      none: "none",
      mic: "mic_only",
      both: "mixed",
      system: "system_only",
    };
    patchRecordingConfig({
      audio: { ...recordingConfig.audio, mode: modeMap[opt] },
    });
  };

  const currentAudioChoice: "none" | "mic" | "both" | "system" =
    recordingConfig.audio.mode === "none"
      ? "none"
      : recordingConfig.audio.mode === "mic_only"
        ? "mic"
        : recordingConfig.audio.mode === "system_only"
          ? "system"
          : "both";

  const cardCls = isLight
    ? "bg-white border-slate-200 shadow-sm"
    : "bg-[#141822] border-slate-800/90 shadow-lg";
  const subSurfaceCls = isLight
    ? "bg-slate-50 border-slate-200"
    : "bg-[#0e1118] border-slate-800";
  const inputCls = isLight
    ? "bg-white border-slate-300 text-slate-900"
    : "bg-[#141822] border-slate-700 text-slate-100";

  return (
    <div className="max-w-3xl mx-auto px-5 py-6 space-y-5">
      {/* Completion Notification Banner (Never auto-opens editor) */}
      {lastFinishedRecording && (
        <div
          className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
            isLight
              ? "bg-emerald-50 border-emerald-200 text-emerald-950"
              : "bg-emerald-500/10 border-emerald-500/35 text-emerald-100"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">
                Recording saved: {lastFinishedRecording.filename}
              </div>
              <div className="text-[11px] opacity-80">
                {formatDuration(lastFinishedRecording.duration_secs)} ·{" "}
                {lastFinishedRecording.width}×{lastFinishedRecording.height} ·{" "}
                {formatBytes(lastFinishedRecording.size_bytes)}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              onClick={() => {
                useAppStore.getState().refreshLibrary();
                setPage("recordings");
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-medium"
            >
              View Recording
            </button>
            <button
              onClick={() => openInEditor(lastFinishedRecording.path)}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold"
            >
              <Scissors className="w-3.5 h-3.5" />
              Edit
            </button>
            <button
              onClick={() => api.openFileLocation(lastFinishedRecording.path)}
              className="p-1.5 rounded-lg bg-slate-800/60 hover:bg-slate-800 text-slate-200"
              title="Open Folder"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={clearFinishedRecording}
              className="p-1 text-slate-400 hover:text-slate-200"
              title="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Active recording warning */}
      {recordingStatus.warning && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-2.5 text-xs text-amber-300">
          {recordingStatus.warning}
        </div>
      )}

      {/* CARD 1: "What do you want to capture?" */}
      <section className={`rounded-2xl border p-5 space-y-4 ${cardCls}`}>
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold tracking-tight">
            What do you want to capture?
          </h2>
          <button
            onClick={() => refreshDevices()}
            className="text-xs text-slate-400 hover:text-sky-400 flex items-center gap-1"
            title="Refresh screens, windows, cameras, and audio devices"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {/* 3 Primary Options: Only Screen | Screen + Camera | Only Camera */}
        <div className="grid grid-cols-3 gap-3">
          {(
            [
              {
                id: "only_screen",
                label: "Only Screen",
                icon: Monitor,
              },
              {
                id: "screen_camera",
                label: "Screen + Camera",
                icon: AppWindow,
              },
              {
                id: "only_camera",
                label: "Only Camera",
                icon: Video,
              },
            ] as { id: SourceTargetKind; label: string; icon: typeof Monitor }[]
          ).map((item) => {
            const Icon = item.icon;
            const active = recordingConfig.source_kind === item.id;
            return (
              <button
                key={item.id}
                disabled={isBusy}
                onClick={() => patchRecordingConfig({ source_kind: item.id })}
                className={`flex flex-col items-center justify-center gap-2 py-4 px-3 rounded-xl border text-xs font-semibold transition-all ${
                  active
                    ? "bg-sky-500/15 border-sky-500 text-sky-400 shadow-sm"
                    : isLight
                      ? "bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300"
                      : "bg-[#0e1118] border-slate-800 text-slate-300 hover:border-slate-700"
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Camera selector when Screen + Camera or Only Camera is active */}
        {recordingConfig.source_kind !== "only_screen" && (
          <div className={`rounded-xl border p-3 space-y-2 text-xs ${subSurfaceCls}`}>
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium text-slate-400 shrink-0">
                Camera Device
              </span>
              {cameras.length > 0 ? (
                <select
                  value={recordingConfig.camera_device || ""}
                  onChange={(e) =>
                    patchRecordingConfig({ camera_device: e.target.value })
                  }
                  className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs ${inputCls}`}
                >
                  {cameras.map((c) => (
                    <option key={c.id} value={c.path}>
                      {c.name} ({c.path} · {c.max_resolution})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-amber-400">
                  No V4L2 camera detected (/dev/video*)
                </span>
              )}
            </div>
            {recordingConfig.source_kind === "screen_camera" && (
              <div className="flex items-center justify-between gap-3">
                <span className="text-slate-400">Camera Overlay Corner</span>
                <select
                  value={recordingConfig.camera_pip_position}
                  onChange={(e) =>
                    patchRecordingConfig({ camera_pip_position: e.target.value })
                  }
                  className={`rounded-lg border px-2.5 py-1 text-xs ${inputCls}`}
                >
                  <option value="bottom_right">Bottom Right</option>
                  <option value="bottom_left">Bottom Left</option>
                  <option value="top_right">Top Right</option>
                  <option value="top_left">Top Left</option>
                </select>
              </div>
            )}
          </div>
        )}

        {/* Screen Source Sub-Selector */}
        {recordingConfig.source_kind !== "only_camera" && (
          <div className={`rounded-xl border p-3.5 space-y-3 text-xs ${subSurfaceCls}`}>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["fullscreen", "Entire Screen", Monitor],
                  ["window", "App Window", AppWindow],
                  ["region", "Custom Region", Crop],
                  ["browser_window", "Browser Window", Globe],
                  ["browser_tab", "Browser Tab", Globe],
                ] as [CaptureMode, string, typeof Monitor][]
              ).map(([id, lbl, Icon]) => {
                const active = recordingConfig.mode === id;
                return (
                  <button
                    key={id}
                    disabled={isBusy}
                    onClick={() => patchRecordingConfig({ mode: id })}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-medium transition-colors ${
                      active
                        ? "bg-sky-500/20 border-sky-500/60 text-sky-400"
                        : isLight
                          ? "bg-white border-slate-200 text-slate-700"
                          : "bg-[#141822] border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {lbl}
                  </button>
                );
              })}
            </div>

            {recordingConfig.mode === "fullscreen" && monitors.length > 0 && (
              <div className="flex items-center gap-3">
                <span className="text-slate-400 shrink-0">Monitor</span>
                <select
                  value={recordingConfig.monitor_name || ""}
                  onChange={(e) =>
                    patchRecordingConfig({ monitor_name: e.target.value })
                  }
                  className={`flex-1 rounded-lg border px-2.5 py-1.5 ${inputCls}`}
                >
                  {monitors.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name} ({m.width}×{m.height})
                      {m.is_primary ? " — Primary" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {(recordingConfig.mode === "window" ||
              recordingConfig.mode === "browser_window") && (
              <div className="space-y-1.5">
                <select
                  value={recordingConfig.window_id || ""}
                  onChange={(e) =>
                    patchRecordingConfig({ window_id: e.target.value })
                  }
                  className={`w-full rounded-lg border px-2.5 py-1.5 ${inputCls}`}
                >
                  <option value="">
                    Select window (or Wayland Portal picker on Start)…
                  </option>
                  {(recordingConfig.mode === "browser_window"
                    ? browserWindows
                    : windows
                  ).map((w) => (
                    <option key={w.id} value={w.id}>
                      [{w.app_class || "App"}] {w.title} ({w.width}×{w.height})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {recordingConfig.mode === "browser_tab" && (
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      browserExt.connected ? "bg-emerald-400" : "bg-amber-400"
                    }`}
                  />
                  {browserExt.connected
                    ? `Connected: ${browserExt.active_tab_title}`
                    : `Load browser-extension/ in Chrome & click Connect Tab (ws://127.0.0.1:${browserExt.ws_port})`}
                </span>
              </div>
            )}

            {recordingConfig.mode === "region" && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  onClick={() => api.openRegionSelector("recording")}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500 text-slate-950 font-semibold"
                >
                  <Crop className="w-3.5 h-3.5" />
                  Select Region on Screen
                </button>
                <span className="font-mono text-slate-400">
                  {recordingConfig.region?.width ?? 1280}×
                  {recordingConfig.region?.height ?? 720} at (
                  {recordingConfig.region?.x ?? 100},
                  {recordingConfig.region?.y ?? 100})
                </span>
              </div>
            )}
          </div>
        )}

        {/* Compact Cursor & Output Summary Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={recordingConfig.cursor.show_cursor}
                onChange={(e) =>
                  patchRecordingConfig({
                    cursor: {
                      ...recordingConfig.cursor,
                      show_cursor: e.target.checked,
                    },
                  })
                }
                className="accent-sky-500"
              />
              <MousePointer className="w-3.5 h-3.5 text-slate-400" />
              <span>Cursor</span>
            </label>

            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={recordingConfig.cursor.highlight_clicks}
                onChange={(e) =>
                  patchRecordingConfig({
                    cursor: {
                      ...recordingConfig.cursor,
                      highlight_clicks: e.target.checked,
                    },
                  })
                }
                className="accent-sky-500"
              />
              <span>Click Highlight</span>
            </label>
          </div>

          <button
            onClick={() => setShowAdvancedOptions((s) => !s)}
            className="flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium"
          >
            <Sliders className="w-3.5 h-3.5" />
            {recordingConfig.format.toUpperCase()} · {recordingConfig.fps}fps ·{" "}
            {recordingConfig.codec.toUpperCase()}
            {showAdvancedOptions ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {showAdvancedOptions && (
          <div className={`rounded-xl border p-3 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs ${subSurfaceCls}`}>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Preset</label>
              <select
                value=""
                onChange={(e) => {
                  const p = presets.find((x) => x.id === e.target.value);
                  if (p) applyPreset(p);
                }}
                className={`w-full rounded-lg border px-2 py-1.5 ${inputCls}`}
              >
                <option value="" disabled>
                  Quick Preset…
                </option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Format</label>
              <select
                value={recordingConfig.format}
                onChange={(e) =>
                  patchRecordingConfig({ format: e.target.value as OutputFormat })
                }
                className={`w-full rounded-lg border px-2 py-1.5 uppercase ${inputCls}`}
              >
                {(["mp4", "mkv", "webm", "mov", "gif", "avi"] as OutputFormat[]).map(
                  (f) => (
                    <option key={f} value={f}>
                      {f.toUpperCase()}
                    </option>
                  )
                )}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Codec</label>
              <select
                value={recordingConfig.codec}
                onChange={(e) =>
                  patchRecordingConfig({ codec: e.target.value as VideoCodec })
                }
                className={`w-full rounded-lg border px-2 py-1.5 uppercase ${inputCls}`}
              >
                {(["h264", "h265", "av1", "vp9", "vp8"] as VideoCodec[]).map(
                  (c) => (
                    <option key={c} value={c}>
                      {c.toUpperCase()}
                    </option>
                  )
                )}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">FPS / Quality</label>
              <div className="flex gap-1">
                <select
                  value={recordingConfig.fps}
                  onChange={(e) =>
                    patchRecordingConfig({ fps: Number(e.target.value) })
                  }
                  className={`w-1/2 rounded-lg border px-1.5 py-1.5 ${inputCls}`}
                >
                  {[24, 30, 48, 60, 120].map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
                <select
                  value={recordingConfig.quality}
                  onChange={(e) =>
                    patchRecordingConfig({
                      quality: e.target.value as QualityPreset,
                    })
                  }
                  className={`w-1/2 rounded-lg border px-1.5 py-1.5 capitalize ${inputCls}`}
                >
                  {(["lossless", "high", "balanced", "compact"] as QualityPreset[]).map(
                    (q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    )
                  )}
                </select>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* CARD 2: "Record audio?" */}
      <section className={`rounded-2xl border p-5 space-y-4 ${cardCls}`}>
        <h2 className="text-base font-semibold tracking-tight">
          Record audio?
        </h2>

        {/* 4 Audio Options */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {(
            [
              { id: "none", label: "None", icon: VolumeOff },
              { id: "mic", label: "Microphone", icon: Mic },
              { id: "both", label: "System + Mic", icon: Volume2 },
              { id: "system", label: "System", icon: Volume2 },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = currentAudioChoice === item.id;
            return (
              <button
                key={item.id}
                disabled={isBusy}
                onClick={() => setAudioOption(item.id)}
                className={`flex flex-col items-center justify-center gap-2 py-3.5 px-2 rounded-xl border text-xs font-semibold transition-all ${
                  active
                    ? "bg-sky-500/15 border-sky-500 text-sky-400 shadow-sm"
                    : isLight
                      ? "bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300"
                      : "bg-[#0e1118] border-slate-800 text-slate-300 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center gap-1">
                  <Icon className="w-4 h-4" />
                  {item.id === "both" && <Mic className="w-4 h-4" />}
                </div>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Dynamic Configuration for Selected Audio Option */}
        {currentAudioChoice !== "none" && (
          <div className={`rounded-xl border p-3.5 space-y-3 text-xs ${subSurfaceCls}`}>
            {micEnabled && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-sky-400" />
                    Microphone
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleMicTest}
                      disabled={testingMic || isBusy}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 font-medium"
                    >
                      {testingMic ? "Testing…" : "Test Mic"}
                    </button>
                    <button
                      onClick={() =>
                        patchRecordingConfig({
                          audio: {
                            ...recordingConfig.audio,
                            mic_muted: !recordingConfig.audio.mic_muted,
                          },
                        })
                      }
                      className={`p-1.5 rounded-lg border ${
                        recordingConfig.audio.mic_muted
                          ? "bg-rose-500/20 border-rose-500/40 text-rose-400"
                          : "bg-slate-800 border-slate-700 text-slate-200"
                      }`}
                    >
                      {recordingConfig.audio.mic_muted ? (
                        <MicOff className="w-3.5 h-3.5" />
                      ) : (
                        <Mic className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                  <select
                    value={recordingConfig.audio.mic_device || ""}
                    onChange={(e) =>
                      patchRecordingConfig({
                        audio: {
                          ...recordingConfig.audio,
                          mic_device: e.target.value,
                        },
                      })
                    }
                    className={`rounded-lg border px-2.5 py-1.5 ${inputCls}`}
                  >
                    {mics.length === 0 ? (
                      <option value="">No microphone found</option>
                    ) : (
                      mics.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.description}
                        </option>
                      ))
                    )}
                  </select>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 w-16 shrink-0">
                      Gain {Math.round(recordingConfig.audio.mic_gain * 100)}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={2.5}
                      step={0.05}
                      value={recordingConfig.audio.mic_gain}
                      onChange={(e) => {
                        const g = Number(e.target.value);
                        patchRecordingConfig({
                          audio: { ...recordingConfig.audio, mic_gain: g },
                        });
                        api.updateAudioMeterGain(g).catch(() => {});
                      }}
                      className="flex-1 accent-sky-400"
                    />
                  </div>
                </div>
                {!isBusy && (
                  <AudioMeterBar muted={recordingConfig.audio.mic_muted} />
                )}
                {micTestMsg && (
                  <div className="text-[11px] text-sky-400">{micTestMsg}</div>
                )}
              </div>
            )}

            {sysEnabled && (
              <div
                className={`space-y-2 ${
                  micEnabled ? "pt-2.5 border-t border-slate-800/70" : ""
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-blue-400" />
                    System Audio Output Monitor
                  </span>
                  <button
                    onClick={() =>
                      patchRecordingConfig({
                        audio: {
                          ...recordingConfig.audio,
                          system_muted: !recordingConfig.audio.system_muted,
                        },
                      })
                    }
                    className={`p-1.5 rounded-lg border ${
                      recordingConfig.audio.system_muted
                        ? "bg-rose-500/20 border-rose-500/40 text-rose-400"
                        : "bg-slate-800 border-slate-700 text-slate-200"
                    }`}
                  >
                    {recordingConfig.audio.system_muted ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <select
                  value={recordingConfig.audio.system_device || ""}
                  onChange={(e) =>
                    patchRecordingConfig({
                      audio: {
                        ...recordingConfig.audio,
                        system_device: e.target.value,
                      },
                    })
                  }
                  className={`w-full rounded-lg border px-2.5 py-1.5 ${inputCls}`}
                >
                  {sysMonitors.length === 0 ? (
                    <option value="">No system monitor source found</option>
                  ) : (
                    sysMonitors.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.description}
                      </option>
                    ))
                  )}
                </select>
              </div>
            )}

            {currentAudioChoice === "both" && (
              <label className="flex items-center justify-between pt-2 border-t border-slate-800/70 cursor-pointer">
                <span className="text-slate-400">
                  Record Mic & System as separate audio tracks (MKV/MP4/MOV)
                </span>
                <input
                  type="checkbox"
                  checked={recordingConfig.audio.mode === "separate_tracks"}
                  onChange={(e) =>
                    patchRecordingConfig({
                      audio: {
                        ...recordingConfig.audio,
                        mode: e.target.checked ? "separate_tracks" : "mixed",
                      },
                    })
                  }
                  className="accent-sky-400"
                />
              </label>
            )}
          </div>
        )}
      </section>

      {/* BOTTOM: Prominent Full-Width Start Recording Action */}
      {!isBusy ? (
        <button
          disabled={starting}
          onClick={handleStart}
          className="w-full py-4 rounded-2xl bg-sky-500 hover:bg-sky-400 active:scale-[0.995] text-slate-950 font-bold text-base shadow-lg shadow-sky-950/30 flex items-center justify-center gap-2.5 transition-all disabled:opacity-60"
        >
          <Disc className="w-5 h-5" />
          {starting ? "Starting Capture…" : "Start Recording"}
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() =>
              isRec ? api.pauseRecording() : api.resumeRecording()
            }
            className="py-4 rounded-2xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-bold text-sm flex items-center justify-center gap-2"
          >
            {isRec ? (
              <>
                <Pause className="w-5 h-5" /> Pause
              </>
            ) : (
              <>
                <Play className="w-5 h-5" /> Resume
              </>
            )}
          </button>
          <button
            onClick={() => api.stopRecording().catch((e) => showToast("error", String(e)))}
            className="py-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg"
          >
            <Square className="w-5 h-5" />
            Stop ({formatDuration(recordingStatus.elapsed_ms / 1000)})
          </button>
        </div>
      )}
    </div>
  );
}

