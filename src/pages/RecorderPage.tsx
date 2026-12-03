import { useEffect, useState } from "react";
import {
  AppWindow,
  BookmarkPlus,
  Compass,
  Crop,
  Disc,
  Globe,
  Mic,
  MicOff,
  Monitor,
  MousePointer,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { api, formatDuration } from "../lib/tauri";
import { AudioMeterBar } from "../components/AudioMeterBar";
import type {
  AudioTrackMode,
  CaptureMode,
  HardwareAccel,
  OutputFormat,
  QualityPreset,
  VideoCodec,
} from "../types";

const MODES: {
  id: CaptureMode;
  label: string;
  desc: string;
  icon: typeof Monitor;
}[] = [
  {
    id: "fullscreen",
    label: "Full Screen",
    desc: "Entire monitor display",
    icon: Monitor,
  },
  {
    id: "window",
    label: "Window",
    desc: "Single app window",
    icon: AppWindow,
  },
  {
    id: "browser_window",
    label: "Browser Window",
    desc: "Chrome / Firefox window",
    icon: Compass,
  },
  {
    id: "browser_tab",
    label: "Browser Tab",
    desc: "Tab-only via extension",
    icon: Globe,
  },
  {
    id: "region",
    label: "Custom Region",
    desc: "Draw & resize area",
    icon: Crop,
  },
];

const ASPECT_RATIOS: { label: string; ratio: [number, number] | null }[] = [
  { label: "16:9", ratio: [16, 9] },
  { label: "9:16", ratio: [9, 16] },
  { label: "1:1", ratio: [1, 1] },
  { label: "4:3", ratio: [4, 3] },
  { label: "Custom", ratio: null },
];

export function RecorderPage() {
  const {
    recordingConfig,
    patchRecordingConfig,
    recordingStatus,
    monitors,
    windows,
    audioDevices,
    diagnostics,
    browserExt,
    presets,
    applyPreset,
    saveCustomPreset,
    refreshDevices,
    showToast,
  } = useAppStore();

  const [testingMic, setTestingMic] = useState(false);
  const [micTestResult, setMicTestResult] = useState<string | null>(null);
  const [presetName, setPresetName] = useState("");
  const [showPresetModal, setShowPresetModal] = useState(false);

  const isRec = recordingStatus.state === "recording";
  const isPaused = recordingStatus.state === "paused";
  const isBusy = isRec || isPaused || recordingStatus.state === "finalizing";

  const mics = audioDevices.filter((d) => d.kind === "microphone");
  const sysMonitors = audioDevices.filter((d) => d.kind === "system_monitor");
  const browserWindows = windows.filter((w) => w.is_browser);
  const displayWindows =
    recordingConfig.mode === "browser_window" ? browserWindows : windows;

  useEffect(() => {
    api
      .startAudioMeter(
        recordingConfig.audio.mic_device,
        recordingConfig.audio.mic_gain
      )
      .catch(() => {});
    return () => {
      api.stopAudioMeter().catch(() => {});
    };
  }, [recordingConfig.audio.mic_device]);

  const handleMicGainChange = (gain: number) => {
    patchRecordingConfig({
      audio: { ...recordingConfig.audio, mic_gain: gain },
    });
    api.updateAudioMeterGain(gain).catch(() => {});
  };

  const handleMicTest = async () => {
    setTestingMic(true);
    setMicTestResult("Recording 2s sample & playing back…");
    try {
      const res = await api.testMicrophone(
        recordingConfig.audio.mic_device,
        recordingConfig.audio.mic_gain
      );
      setMicTestResult(
        `Verified! RMS ${res.rms_db.toFixed(1)} dBFS · Peak ${res.peak_db.toFixed(1)} dBFS`
      );
      showToast("success", "Microphone test completed");
    } catch (e) {
      setMicTestResult(`Test failed: ${String(e)}`);
      showToast("error", String(e));
    } finally {
      setTestingMic(false);
    }
  };

  const handleStart = async () => {
    try {
      await api.startRecording(recordingConfig);
      if (recordingConfig.exclude_controller) {
        await api.openFloatingController().catch(() => {});
      }
    } catch (e) {
      showToast("error", String(e));
    }
  };

  const handlePauseResume = async () => {
    try {
      if (isRec) {
        await api.pauseRecording();
      } else if (isPaused) {
        await api.resumeRecording();
      }
    } catch (e) {
      showToast("error", String(e));
    }
  };

  const handleStop = async () => {
    try {
      await api.stopRecording();
    } catch (e) {
      showToast("error", String(e));
    }
  };

  const applyAspectRatio = (label: string, ratio: [number, number] | null) => {
    const cur = recordingConfig.region || {
      x: 100,
      y: 100,
      width: 1280,
      height: 720,
    };
    if (!ratio) {
      patchRecordingConfig({
        region: { ...cur, aspect_ratio: "Custom" },
      });
      return;
    }
    const newH = Math.round((cur.width * ratio[1]) / ratio[0]);
    patchRecordingConfig({
      region: {
        ...cur,
        height: Math.max(64, newH - (newH % 2)),
        aspect_ratio: label,
      },
    });
  };

  const handleSavePreset = async () => {
    if (!presetName.trim()) return;
    await saveCustomPreset({
      id: `custom-${Date.now()}`,
      name: presetName.trim(),
      description: `Custom ${recordingConfig.format.toUpperCase()} ${recordingConfig.fps}fps preset`,
      builtin: false,
      config: {
        mode: recordingConfig.mode,
        resolution: recordingConfig.resolution,
        fps: recordingConfig.fps,
        format: recordingConfig.format,
        codec: recordingConfig.codec,
        quality: recordingConfig.quality,
        audio_mode: recordingConfig.audio.mode,
        show_cursor: recordingConfig.cursor.show_cursor,
        highlight_clicks: recordingConfig.cursor.highlight_clicks,
        gif_fps: recordingConfig.gif.fps,
        gif_width: recordingConfig.gif.max_width,
      },
    });
    setPresetName("");
    setShowPresetModal(false);
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header + Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Recording Studio</h1>
          <p className="text-xs text-slate-400">
            Configure capture source, audio routing, cursor behavior, and output
            encoding
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Apply preset"
            onChange={(e) => {
              const p = presets.find((pr) => pr.id === e.target.value);
              if (p) applyPreset(p);
            }}
            defaultValue=""
            className="bg-[#161b24] border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-cyan-500"
          >
            <option value="" disabled>
              Load Preset…
            </option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            onClick={() => setShowPresetModal(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#161b24] hover:bg-[#1d2431] border border-slate-700/80 text-xs text-slate-200"
          >
            <BookmarkPlus className="w-3.5 h-3.5 text-cyan-400" />
            Save Preset
          </button>

          <button
            onClick={() => refreshDevices()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#161b24] hover:bg-[#1d2431] border border-slate-700/80 text-xs text-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>

          {!isBusy ? (
            <button
              onClick={handleStart}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 font-semibold text-sm shadow-lg"
            >
              <Disc className="w-4 h-4" />
              Start Recording
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                onClick={handlePauseResume}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-xs font-semibold"
              >
                {isRec ? (
                  <>
                    <Pause className="w-4 h-4" /> Pause
                  </>
                ) : (
                  <>
                    <Play className="w-4 h-4" /> Resume
                  </>
                )}
              </button>
              <button
                onClick={handleStop}
                className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold"
              >
                <Square className="w-4 h-4" />
                Stop ({formatDuration(recordingStatus.elapsed_ms / 1000)})
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Warning banner */}
      {recordingStatus.warning && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-4 py-3 text-xs text-amber-200">
          {recordingStatus.warning}
        </div>
      )}

      {/* 1. Recording Mode Selection */}
      <section className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          1. Capture Source & Mode
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {MODES.map((m) => {
            const Icon = m.icon;
            const active = recordingConfig.mode === m.id;
            return (
              <button
                key={m.id}
                disabled={isBusy}
                onClick={() => patchRecordingConfig({ mode: m.id })}
                className={`p-3.5 rounded-xl border text-left transition-all ${
                  active
                    ? "bg-cyan-500/15 border-cyan-500/50 text-white"
                    : "bg-[#10131b] border-slate-800 hover:border-slate-700 text-slate-300"
                }`}
              >
                <Icon
                  className={`w-5 h-5 mb-2 ${
                    active ? "text-cyan-400" : "text-slate-400"
                  }`}
                />
                <div className="text-xs font-semibold">{m.label}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{m.desc}</div>
              </button>
            );
          })}
        </div>

        {/* Mode-specific selector */}
        {recordingConfig.mode === "fullscreen" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                Target Monitor
              </label>
              <select
                value={recordingConfig.monitor_name || ""}
                onChange={(e) =>
                  patchRecordingConfig({ monitor_name: e.target.value })
                }
                className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100"
              >
                {monitors.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name} ({m.width}×{m.height} @ {m.x},{m.y})
                    {m.is_primary ? " — Primary" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-3 text-xs text-slate-400 flex items-center">
              {diagnostics?.display_server === "wayland"
                ? "On Wayland, the XDG Desktop Portal picker confirms your monitor permission (persisted with a restore token)."
                : "On X11, the selected monitor geometry is captured directly via x11grab."}
            </div>
          </div>
        )}

        {(recordingConfig.mode === "window" ||
          recordingConfig.mode === "browser_window") && (
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <label className="text-xs text-slate-400">
                {recordingConfig.mode === "browser_window"
                  ? "Select Browser Window (captures entire browser window)"
                  : "Select Application Window"}
              </label>
              {diagnostics?.display_server === "wayland" && (
                <span className="text-[11px] text-cyan-400">
                  Wayland native windows are chosen in the Portal window picker on
                  Start
                </span>
              )}
            </div>
            {displayWindows.length > 0 ? (
              <select
                value={recordingConfig.window_id || ""}
                onChange={(e) =>
                  patchRecordingConfig({ window_id: e.target.value })
                }
                className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 text-sm text-slate-100"
              >
                <option value="">
                  {diagnostics?.display_server === "wayland"
                    ? "Choose window via XDG Desktop Portal on Start…"
                    : "Select a window…"}
                </option>
                {displayWindows.map((w) => (
                  <option key={w.id} value={w.id}>
                    [{w.app_class || "App"}] {w.title} ({w.width}×{w.height})
                  </option>
                ))}
              </select>
            ) : (
              <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-3 text-xs text-slate-400">
                {diagnostics?.display_server === "wayland"
                  ? "Wayland compositors isolate native window lists for privacy; clicking Start Recording opens the secure GNOME/KDE Window Picker to capture only your chosen window."
                  : "No matching windows detected. Click Refresh after opening your application."}
              </div>
            )}
          </div>
        )}

        {recordingConfig.mode === "browser_tab" && (
          <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    browserExt.connected ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                <span className="text-sm font-semibold text-slate-100">
                  {browserExt.connected
                    ? `Extension Connected: ${browserExt.active_tab_title || "Active Tab Ready"}`
                    : "Browser Extension Not Connected"}
                </span>
              </div>
              <span className="text-xs font-mono text-slate-400">
                ws://127.0.0.1:{browserExt.ws_port}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              True browser tab capture records only the selected tab&apos;s
              rendered viewport and tab audio (not other tabs or desktop UI).
              Load the included{" "}
              <code className="text-cyan-300">browser-extension/</code> folder
              as an unpacked Chrome/Chromium extension and click{" "}
              <strong>Connect Tab</strong> on the tab you wish to capture.
            </p>
            {browserExt.active_tab_url && (
              <div className="text-xs text-cyan-400 truncate">
                Tab URL: {browserExt.active_tab_url}
              </div>
            )}
          </div>
        )}

        {recordingConfig.mode === "region" && (
          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => api.openRegionSelector("recording")}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-xs font-semibold text-cyan-300"
              >
                <Crop className="w-4 h-4" />
                Draw Region on Screen
              </button>
              {ASPECT_RATIOS.map((ar) => (
                <button
                  key={ar.label}
                  onClick={() => applyAspectRatio(ar.label, ar.ratio)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                    recordingConfig.region?.aspect_ratio === ar.label
                      ? "bg-blue-500/20 border-blue-400/50 text-blue-300"
                      : "bg-[#0e1118] border-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {ar.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-4 gap-3">
              {(["x", "y", "width", "height"] as const).map((field) => (
                <div key={field}>
                  <label className="block text-[11px] uppercase text-slate-400 mb-1">
                    {field}
                  </label>
                  <input
                    type="number"
                    value={recordingConfig.region?.[field] ?? 0}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value) || 0);
                      const cur = recordingConfig.region || {
                        x: 0,
                        y: 0,
                        width: 1280,
                        height: 720,
                      };
                      patchRecordingConfig({
                        region: { ...cur, [field]: val },
                      });
                    }}
                    className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-1.5 text-sm font-mono text-slate-100"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 2. Audio System + 3. Cursor & Controller Exclusion */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Audio Recording System */}
        <section className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              2. Audio Recording System
            </h2>
            <span className="text-[11px] text-slate-400">
              PipeWire / PulseAudio
            </span>
          </div>

          {/* 4 Audio Track Modes */}
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Track Routing Mode
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {(
                [
                  ["mic_only", "Microphone Only"],
                  ["system_only", "System Audio Only"],
                  ["mixed", "Mic + System Mixed"],
                  ["separate_tracks", "Separate Tracks"],
                  ["none", "No Audio"],
                ] as [AudioTrackMode, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  disabled={isBusy}
                  onClick={() =>
                    patchRecordingConfig({
                      audio: { ...recordingConfig.audio, mode: id },
                    })
                  }
                  className={`px-3 py-2 rounded-xl border text-xs font-medium transition-all ${
                    recordingConfig.audio.mode === id
                      ? "bg-cyan-500/15 border-cyan-500/40 text-cyan-300"
                      : "bg-[#0e1118] border-slate-800 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {recordingConfig.audio.mode === "separate_tracks" &&
              !["mkv", "mp4", "mov"].includes(recordingConfig.format) && (
                <p className="text-[11px] text-amber-400 mt-1.5">
                  Note: Separate tracks require MKV, MP4, or MOV.{" "}
                  {recordingConfig.format.toUpperCase()} will fall back to
                  mixed/no audio.
                </p>
              )}
          </div>

          {/* Microphone Controls */}
          <div className="rounded-xl bg-[#0e1118] border border-slate-800/80 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Mic className="w-4 h-4 text-cyan-400" />
                Microphone
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleMicTest}
                  disabled={testingMic}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-cyan-300 font-medium"
                >
                  {testingMic ? "Testing…" : "Test Mic (2s)"}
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
                      ? "bg-rose-500/20 border-rose-500/40 text-rose-300"
                      : "bg-slate-800 border-slate-700 text-slate-200"
                  }`}
                  title="Mute/Unmute Microphone"
                >
                  {recordingConfig.audio.mic_muted ? (
                    <MicOff className="w-3.5 h-3.5" />
                  ) : (
                    <Mic className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <select
              value={recordingConfig.audio.mic_device || ""}
              onChange={(e) =>
                patchRecordingConfig({
                  audio: { ...recordingConfig.audio, mic_device: e.target.value },
                })
              }
              className="w-full bg-[#141821] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              {mics.length === 0 ? (
                <option value="">No microphones detected</option>
              ) : (
                mics.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.description} {m.is_default ? "(Default)" : ""}
                  </option>
                ))
              )}
            </select>

            <div className="flex items-center gap-3">
              <span className="text-[11px] text-slate-400 w-16">
                Gain {Math.round(recordingConfig.audio.mic_gain * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={2.5}
                step={0.05}
                value={recordingConfig.audio.mic_gain}
                onChange={(e) => handleMicGainChange(Number(e.target.value))}
                className="flex-1 accent-cyan-400"
              />
            </div>

            <AudioMeterBar muted={recordingConfig.audio.mic_muted} />
            {micTestResult && (
              <div className="text-[11px] text-cyan-300">{micTestResult}</div>
            )}
          </div>

          {/* System Audio Controls */}
          <div className="rounded-xl bg-[#0e1118] border border-slate-800/80 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <Volume2 className="w-4 h-4 text-blue-400" />
                System Audio Monitor
              </div>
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
                    ? "bg-rose-500/20 border-rose-500/40 text-rose-300"
                    : "bg-slate-800 border-slate-700 text-slate-200"
                }`}
                title="Mute/Unmute System Audio"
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
              className="w-full bg-[#141821] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              {sysMonitors.length === 0 ? (
                <option value="">No monitor sources detected</option>
              ) : (
                sysMonitors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.description} {s.is_default ? "(Default)" : ""}
                  </option>
                ))
              )}
            </select>

            <div className="flex items-center gap-3">
              <span className="text-[11px] text-slate-400 w-16">
                Vol {Math.round(recordingConfig.audio.system_volume * 100)}%
              </span>
              <input
                type="range"
                min={0}
                max={2.0}
                step={0.05}
                value={recordingConfig.audio.system_volume}
                onChange={(e) =>
                  patchRecordingConfig({
                    audio: {
                      ...recordingConfig.audio,
                      system_volume: Number(e.target.value),
                    },
                  })
                }
                className="flex-1 accent-blue-400"
              />
            </div>
          </div>
        </section>

        {/* Cursor, Controller Exclusion & Output Format */}
        <div className="space-y-6">
          {/* Cursor Controls */}
          <section className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-2">
                <MousePointer className="w-3.5 h-3.5 text-cyan-400" />
                3. Cursor & Mouse Controls
              </h2>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              {(
                [
                  ["show_cursor", "Show Mouse Cursor"],
                  ["show_clicks", "Show Mouse Clicks"],
                  ["highlight_clicks", "Highlight Clicks"],
                  ["spotlight", "Cursor Spotlight"],
                  ["click_animation", "Click Ripple Animation"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-[#0e1118] border border-slate-800 cursor-pointer"
                >
                  <span className="text-slate-200">{label}</span>
                  <input
                    type="checkbox"
                    checked={recordingConfig.cursor[key]}
                    onChange={(e) =>
                      patchRecordingConfig({
                        cursor: {
                          ...recordingConfig.cursor,
                          [key]: e.target.checked,
                        },
                      })
                    }
                    className="accent-cyan-400 w-4 h-4"
                  />
                </label>
              ))}
            </div>

            <div className="flex items-center gap-4">
              <div className="flex-1">
                <label className="block text-[11px] text-slate-400 mb-1">
                  Highlight Size ({recordingConfig.cursor.highlight_size}px)
                </label>
                <input
                  type="range"
                  min={16}
                  max={80}
                  value={recordingConfig.cursor.highlight_size}
                  onChange={(e) =>
                    patchRecordingConfig({
                      cursor: {
                        ...recordingConfig.cursor,
                        highlight_size: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full accent-cyan-400"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  Color
                </label>
                <input
                  type="color"
                  value={recordingConfig.cursor.highlight_color}
                  onChange={(e) =>
                    patchRecordingConfig({
                      cursor: {
                        ...recordingConfig.cursor,
                        highlight_color: e.target.value,
                      },
                    })
                  }
                  className="w-10 h-8 rounded cursor-pointer bg-transparent border border-slate-700"
                />
              </div>
            </div>

            <label className="flex items-center justify-between p-3 rounded-xl bg-cyan-500/5 border border-cyan-500/20 cursor-pointer">
              <div className="flex items-center gap-2 text-xs text-slate-200">
                <ShieldCheck className="w-4 h-4 text-cyan-400" />
                <span>Exclude Floating Controller from Recording</span>
              </div>
              <input
                type="checkbox"
                checked={recordingConfig.exclude_controller}
                onChange={(e) =>
                  patchRecordingConfig({
                    exclude_controller: e.target.checked,
                  })
                }
                className="accent-cyan-400 w-4 h-4"
              />
            </label>
          </section>

          {/* Format, Resolution, FPS & Codec */}
          <section className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              4. Output Format & Encoding
            </h2>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Format</label>
                <select
                  value={recordingConfig.format}
                  onChange={(e) =>
                    patchRecordingConfig({
                      format: e.target.value as OutputFormat,
                    })
                  }
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100 uppercase"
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
                <label className="block text-slate-400 mb-1">Video Codec</label>
                <select
                  value={recordingConfig.codec}
                  onChange={(e) =>
                    patchRecordingConfig({
                      codec: e.target.value as VideoCodec,
                    })
                  }
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100 uppercase"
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
                <label className="block text-slate-400 mb-1">Quality</label>
                <select
                  value={recordingConfig.quality}
                  onChange={(e) =>
                    patchRecordingConfig({
                      quality: e.target.value as QualityPreset,
                    })
                  }
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100 capitalize"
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

              <div>
                <label className="block text-slate-400 mb-1">Resolution</label>
                <select
                  value={recordingConfig.resolution}
                  onChange={(e) =>
                    patchRecordingConfig({ resolution: e.target.value })
                  }
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100"
                >
                  <option value="native">Native</option>
                  <option value="3840x2160">4K (3840×2160)</option>
                  <option value="2560x1440">1440p (2560×1440)</option>
                  <option value="1920x1080">1080p (1920×1080)</option>
                  <option value="1280x720">720p (1280×720)</option>
                  <option value="854x480">480p (854×480)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Frame Rate</label>
                <select
                  value={recordingConfig.fps}
                  onChange={(e) =>
                    patchRecordingConfig({ fps: Number(e.target.value) })
                  }
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100"
                >
                  {[24, 30, 48, 60, 120].map((fps) => (
                    <option key={fps} value={fps}>
                      {fps} FPS
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">
                  HW Acceleration
                </label>
                <select
                  value={recordingConfig.hw_accel}
                  onChange={(e) =>
                    patchRecordingConfig({
                      hw_accel: e.target.value as HardwareAccel,
                    })
                  }
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100 uppercase"
                >
                  <option value="auto">Auto</option>
                  <option value="none">CPU Software</option>
                  <option value="nvenc">NVIDIA NVENC</option>
                  <option value="vaapi">VA-API</option>
                  <option value="qsv">Intel QSV</option>
                </select>
              </div>
            </div>

            {recordingConfig.format === "gif" && (
              <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-800 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">GIF FPS</label>
                  <input
                    type="number"
                    min={4}
                    max={30}
                    value={recordingConfig.gif.fps}
                    onChange={(e) =>
                      patchRecordingConfig({
                        gif: {
                          ...recordingConfig.gif,
                          fps: Number(e.target.value) || 15,
                        },
                      })
                    }
                    className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Max Width</label>
                  <input
                    type="number"
                    min={160}
                    max={1920}
                    value={recordingConfig.gif.max_width}
                    onChange={(e) =>
                      patchRecordingConfig({
                        gif: {
                          ...recordingConfig.gif,
                          max_width: Number(e.target.value) || 960,
                        },
                      })
                    }
                    className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Palette</label>
                  <select
                    value={recordingConfig.gif.palette_quality}
                    onChange={(e) =>
                      patchRecordingConfig({
                        gif: {
                          ...recordingConfig.gif,
                          palette_quality: e.target.value,
                        },
                      })
                    }
                    className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-1.5"
                  >
                    <option value="diff">Motion Diff</option>
                    <option value="full">Full Frame</option>
                  </select>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Save Custom Preset Modal */}
      {showPresetModal && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="w-full max-w-md rounded-2xl bg-[#141821] border border-slate-700 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">
              Save Custom Recording Preset
            </h3>
            <input
              type="text"
              placeholder="Preset name (e.g. Ultrawide Coding)"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setShowPresetModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                onClick={handleSavePreset}
                className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-semibold text-xs"
              >
                Save Preset
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
