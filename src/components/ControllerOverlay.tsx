import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Disc,
  GripVertical,
  Mic,
  MicOff,
  Pause,
  Play,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { api, formatDuration } from "../lib/tauri";
import type { RecordingStatus } from "../types";

export function ControllerOverlay() {
  const [status, setStatus] = useState<RecordingStatus>({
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
  });

  useEffect(() => {
    api.getRecordingStatus().then(setStatus).catch(() => {});
    const unlisten = listen<RecordingStatus>("recording-status", (ev) => {
      setStatus(ev.payload);
    });
    return () => {
      unlisten.then((u) => u());
    };
  }, []);

  const isRec = status.state === "recording";
  const isPaused = status.state === "paused";
  const isActive = isRec || isPaused;

  const handleStartFromSettings = async () => {
    const settings = await api.getSettings();
    await api.startRecording({
      source_kind: "only_screen",
      camera_device: null,
      camera_pip_position: "bottom_right",
      mode: settings.default_mode,
      monitor_name: null,
      window_id: null,
      region: null,
      resolution: settings.default_resolution,
      fps: settings.default_fps,
      format: settings.default_format,
      codec: settings.default_codec,
      quality: settings.default_quality,
      crf: null,
      video_bitrate_kbps: null,
      hw_accel: settings.hw_accel,
      audio: {
        mode: settings.default_audio_mode,
        mic_device: settings.default_mic,
        mic_muted: false,
        mic_gain: 1.0,
        system_device: settings.default_system_audio,
        system_muted: false,
        system_volume: 1.0,
        audio_bitrate_kbps: settings.default_audio_bitrate_kbps,
      },
      cursor: settings.cursor,
      gif: { fps: 15, max_width: 960, palette_quality: "diff" },
      exclude_controller: settings.exclude_controller,
      output_dir: settings.default_recording_dir,
      filename_prefix: "Recording",
    });
  };

  return (
    <div className="w-screen h-screen flex items-center justify-center bg-transparent p-1.5">
      <div className="w-full h-full rounded-2xl bg-[#11151e]/95 backdrop-blur-md border border-slate-700/90 shadow-2xl px-3 flex items-center justify-between gap-2 text-xs">
        <div
          onMouseDown={() => getCurrentWindow().startDragging()}
          className="cursor-grab active:cursor-grabbing text-slate-500 hover:text-slate-300 p-1"
          title="Drag controller"
        >
          <GripVertical className="w-4 h-4" />
        </div>

        {/* Recording Indicator + Timer */}
        <div className="flex items-center gap-2 min-w-[92px]">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              isRec
                ? "bg-rose-500 animate-pulse shadow-[0_0_8px_rgba(244,63,94,0.9)]"
                : isPaused
                  ? "bg-amber-400"
                  : "bg-slate-600"
            }`}
          />
          <span className="font-mono font-semibold text-slate-100">
            {formatDuration(status.elapsed_ms / 1000)}
          </span>
        </div>

        {/* Controls */}
        <div className="flex items-center gap-1.5">
          {!isActive ? (
            <button
              onClick={() => handleStartFromSettings().catch(() => {})}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold"
              title="Start Recording"
            >
              <Disc className="w-3.5 h-3.5" />
              Rec
            </button>
          ) : (
            <>
              <button
                onClick={() =>
                  isRec ? api.pauseRecording() : api.resumeRecording()
                }
                className="p-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-300"
                title={isRec ? "Pause" : "Resume"}
              >
                {isRec ? (
                  <Pause className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                onClick={() => api.stopRecording()}
                className="p-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white"
                title="Stop Recording"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          <button
            onClick={() => api.toggleRecordingMicMute().catch(() => {})}
            className={`p-2 rounded-xl ${
              status.mic_muted
                ? "bg-rose-500/20 text-rose-300"
                : status.mic_active
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "bg-slate-800 text-slate-400"
            }`}
            title="Microphone Status / Mute"
          >
            {status.mic_muted ? (
              <MicOff className="w-3.5 h-3.5" />
            ) : (
              <Mic className="w-3.5 h-3.5" />
            )}
          </button>

          <div
            className={`p-2 rounded-xl ${
              status.system_muted
                ? "bg-rose-500/20 text-rose-300"
                : status.system_audio_active
                  ? "bg-blue-500/20 text-blue-300"
                  : "bg-slate-800 text-slate-400"
            }`}
            title="System Audio Status"
          >
            {status.system_muted ? (
              <VolumeX className="w-3.5 h-3.5" />
            ) : (
              <Volume2 className="w-3.5 h-3.5" />
            )}
          </div>
        </div>

        <button
          onClick={() => api.closeFloatingController()}
          className="p-1 rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800"
          title="Hide Floating Controller"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

