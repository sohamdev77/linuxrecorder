import {
  Activity,
  Disc,
  Film,
  HardDrive,
  Mic,
  Play,
  Radio,
  Scissors,
  Sparkles,
  Volume2,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { api, formatBytes, formatDuration, mediaUrl } from "../lib/tauri";
import { AudioMeterBar } from "../components/AudioMeterBar";

export function HomePage() {
  const {
    presets,
    applyPreset,
    recordingConfig,
    recordingStatus,
    recordings,
    diagnostics,
    audioDevices,
    mediaServerPort,
    setPage,
    openInEditor,
    showToast,
  } = useAppStore();

  const isRec = recordingStatus.state === "recording";
  const isPaused = recordingStatus.state === "paused";
  const activeMic = audioDevices.find(
    (d) => d.id === recordingConfig.audio.mic_device
  );
  const activeSys = audioDevices.find(
    (d) => d.id === recordingConfig.audio.system_device
  );

  const freePct =
    diagnostics && diagnostics.storage_total_bytes > 0
      ? Math.round(
          ((diagnostics.storage_total_bytes - diagnostics.storage_free_bytes) /
            diagnostics.storage_total_bytes) *
            100
        )
      : 0;

  const handleQuickStart = async () => {
    try {
      if (isRec || isPaused) {
        await api.stopRecording();
      } else {
        await api.startRecording(recordingConfig);
        if (recordingConfig.exclude_controller) {
          await api.openFloatingController().catch(() => {});
        }
      }
    } catch (e) {
      showToast("error", String(e));
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Hero Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-[#161b26] via-[#131722] to-[#0f131b] border border-slate-800/90 p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-xl">
        <div className="space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 text-xs font-medium">
            <Activity className="w-3.5 h-3.5" />
            {diagnostics
              ? `${diagnostics.distro} · ${diagnostics.display_server.toUpperCase()} · ${
                  diagnostics.pipewire_running ? "PipeWire Active" : "Audio Ready"
                }`
              : "Linux Capture Studio"}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Capture, edit, and ship crisp Linux screen recordings
          </h1>
          <p className="text-sm text-slate-400">
            Native Wayland Portal + PipeWire & X11 capture with synchronized
            microphone and system audio, cursor exclusion, and non-destructive
            FFmpeg editing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setPage("recorder")}
            className="px-4 py-3 rounded-xl bg-slate-800/80 hover:bg-slate-800 border border-slate-700 text-sm font-medium text-slate-200 transition-colors"
          >
            Configure Source
          </button>
          <button
            onClick={handleQuickStart}
            className={`flex items-center gap-2.5 px-6 py-3.5 rounded-xl font-semibold text-sm shadow-lg transition-all ${
              isRec || isPaused
                ? "bg-rose-600 hover:bg-rose-500 text-white shadow-rose-900/40"
                : "bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-slate-950 shadow-cyan-950/50"
            }`}
          >
            <Disc className="w-5 h-5" />
            {isRec || isPaused
              ? `Stop Recording (${formatDuration(recordingStatus.elapsed_ms / 1000)})`
              : "Start Recording"}
          </button>
        </div>
      </div>

      {/* Summary Grid: Config, Audio, Storage */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Active Configuration
            </span>
            <Radio className="w-4 h-4 text-cyan-400" />
          </div>
          <div className="grid grid-cols-2 gap-y-2 text-sm">
            <span className="text-slate-400">Mode</span>
            <span className="text-slate-100 font-medium capitalize">
              {recordingConfig.mode.replace("_", " ")}
            </span>
            <span className="text-slate-400">Format & Codec</span>
            <span className="text-slate-100 font-medium uppercase">
              {recordingConfig.format} · {recordingConfig.codec}
            </span>
            <span className="text-slate-400">Resolution / FPS</span>
            <span className="text-slate-100 font-medium">
              {recordingConfig.resolution} @ {recordingConfig.fps}fps
            </span>
            <span className="text-slate-400">Audio Mode</span>
            <span className="text-slate-100 font-medium capitalize">
              {recordingConfig.audio.mode.replace("_", " ")}
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Audio Devices
            </span>
            <Mic className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center gap-2 text-slate-300 truncate">
              <Mic className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
              <span className="truncate">
                {activeMic?.description || "Default Microphone"}
              </span>
            </div>
            <div className="flex items-center gap-2 text-slate-300 truncate">
              <Volume2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
              <span className="truncate">
                {activeSys?.description || "Default System Audio Monitor"}
              </span>
            </div>
          </div>
          <AudioMeterBar muted={recordingConfig.audio.mic_muted} />
        </div>

        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Storage
            </span>
            <HardDrive className="w-4 h-4 text-blue-400" />
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-slate-300 font-medium">
                {diagnostics
                  ? `${formatBytes(diagnostics.storage_free_bytes)} free`
                  : "Checking…"}
              </span>
              <span className="text-slate-400">
                {diagnostics
                  ? `of ${formatBytes(diagnostics.storage_total_bytes)}`
                  : ""}
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-900 border border-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-blue-500 to-cyan-400"
                style={{ width: `${freePct}%` }}
              />
            </div>
            <div className="text-xs text-slate-500 truncate">
              {diagnostics?.storage_path}
            </div>
          </div>
        </div>
      </div>

      {/* Quick Recording Presets */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            Quick Recording Presets
          </h2>
          <button
            onClick={() => setPage("recorder")}
            className="text-xs text-cyan-400 hover:text-cyan-300"
          >
            Customize in Recorder →
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {presets.slice(0, 9).map((preset) => (
            <button
              key={preset.id}
              onClick={() => {
                applyPreset(preset);
                setPage("recorder");
              }}
              className="text-left rounded-xl bg-[#141821] hover:bg-[#1a202c] border border-slate-800/90 hover:border-cyan-500/40 p-4 transition-all space-y-1.5 group"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-100 group-hover:text-cyan-300 transition-colors">
                  {preset.name}
                </span>
                <span className="text-[11px] uppercase px-2 py-0.5 rounded-md bg-slate-800 text-slate-300 font-mono">
                  {preset.config.format} · {preset.config.fps}fps
                </span>
              </div>
              <p className="text-xs text-slate-400 line-clamp-2">
                {preset.description}
              </p>
            </button>
          ))}
        </div>
      </div>

      {/* Recent Recordings */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-2">
            <Film className="w-4 h-4 text-blue-400" />
            Recent Recordings
          </h2>
          <button
            onClick={() => setPage("recordings")}
            className="text-xs text-cyan-400 hover:text-cyan-300"
          >
            View All ({recordings.length}) →
          </button>
        </div>

        {recordings.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-500">
            No recordings yet. Click{" "}
            <span className="text-cyan-400 font-medium">Start Recording</span>{" "}
            above to capture your first clip.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {recordings.slice(0, 4).map((rec) => (
              <div
                key={rec.path}
                className="rounded-xl bg-[#141821] border border-slate-800/90 overflow-hidden flex flex-col"
              >
                <div className="aspect-video bg-slate-950 relative overflow-hidden">
                  {rec.thumbnail_path && mediaServerPort ? (
                    <img
                      src={mediaUrl(mediaServerPort, rec.thumbnail_path)}
                      alt={rec.filename}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-600">
                      <Play className="w-8 h-8" />
                    </div>
                  )}
                  <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 text-[11px] font-mono text-slate-100">
                    {formatDuration(rec.duration_secs)}
                  </span>
                </div>
                <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-medium text-slate-100 truncate">
                      {rec.filename}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {rec.width}×{rec.height} · {formatBytes(rec.size_bytes)}
                    </div>
                  </div>
                  <button
                    onClick={() => openInEditor(rec.path)}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-cyan-500/20 border border-slate-700 hover:border-cyan-500/40 text-xs font-medium text-slate-200 transition-colors"
                  >
                    <Scissors className="w-3.5 h-3.5 text-cyan-400" />
                    Edit
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

