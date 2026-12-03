import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open as openFileDialog, save as saveFileDialog } from "@tauri-apps/plugin-dialog";
import {
  Crop,
  Download,
  Film,
  FolderPlus,
  Music,
  Pause,
  Play,
  Plus,
  RotateCw,
  Scissors,
  Square,
  Trash2,
  Type,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { api, formatDuration, mediaUrl } from "../lib/tauri";
import type {
  EditorProject,
  HardwareAccel,
  OutputFormat,
  QualityPreset,
  TimelineClip,
  VideoCodec,
} from "../types";

const EMPTY_PROJECT: EditorProject = {
  clips: [],
  crop: null,
  resize_width: null,
  resize_height: null,
  rotation: 0,
  video_fade_in: 0,
  video_fade_out: 0,
  audio_fade_in: 0,
  audio_fade_out: 0,
  master_volume: 1.0,
  master_muted: false,
  text_overlays: [],
  shape_overlays: [],
  bg_music: null,
  export_range_start: null,
  export_range_end: null,
};

export function EditorPage() {
  const {
    recordings,
    mediaServerPort,
    settings,
    refreshLibrary,
    showToast,
  } = useAppStore();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [project, setProject] = useState<EditorProject>(EMPTY_PROJECT);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string>("");
  const [waveform, setWaveform] = useState<number[]>([]);
  const [sourceWidth, setSourceWidth] = useState<number>(1920);
  const [sourceHeight, setSourceHeight] = useState<number>(1080);

  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [toolTab, setToolTab] = useState<"clip" | "overlays" | "audio" | "export">(
    "clip"
  );

  // Export options
  const [exportFormat, setExportFormat] = useState<OutputFormat>("mp4");
  const [exportCodec, setExportCodec] = useState<VideoCodec>("h264");
  const [exportQuality, setExportQuality] = useState<QualityPreset>("high");
  const [exportHw, setExportHw] = useState<HardwareAccel>("auto");
  const [exportProgress, setExportProgress] = useState<number | null>(null);

  // New overlay builders
  const [newText, setNewText] = useState("Key Takeaway");
  const [newTextColor, setNewTextColor] = useState("#ffffff");
  const [newShapeColor, setNewShapeColor] = useState("#22d3ee");

  // Compute clip timeline offsets
  const clipSpans = useMemo(() => {
    let cursor = 0;
    return project.clips.map((c) => {
      const dur = Math.max(0.1, (c.trim_end - c.trim_start) / c.speed);
      const start = cursor;
      cursor += dur;
      return { clip: c, start, end: cursor, dur };
    });
  }, [project.clips]);

  const totalDuration = clipSpans.length
    ? clipSpans[clipSpans.length - 1].end
    : 0;

  const selectedClip =
    project.clips.find((c) => c.id === selectedClipId) ||
    project.clips[0] ||
    null;

  const activeSpan = useMemo(() => {
    return (
      clipSpans.find((s) => playhead >= s.start && playhead <= s.end) ||
      clipSpans[0] ||
      null
    );
  }, [clipSpans, playhead]);

  useEffect(() => {
    const unlistenPromise = listen<number>("editor-export-progress", (ev) => {
      setExportProgress(ev.payload);
    });
    return () => {
      unlistenPromise.then((u) => u());
    };
  }, []);

  const loadVideoIntoProject = async (path: string, append = false) => {
    try {
      const [playable, meta, peaks] = await api.prepareEditorPreview(path);
      const newClip: TimelineClip = {
        id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source_path: path,
        label: meta.filename,
        trim_start: 0,
        trim_end: Math.max(0.2, meta.duration_secs),
        source_duration: Math.max(0.2, meta.duration_secs),
        speed: 1.0,
        volume: 1.0,
        muted: false,
      };
      if (!append) {
        setProject({ ...EMPTY_PROJECT, clips: [newClip] });
        setSelectedClipId(newClip.id);
        setPreviewSrc(mediaUrl(mediaServerPort, playable));
        setWaveform(peaks);
        setSourceWidth(meta.width || 1920);
        setSourceHeight(meta.height || 1080);
        setPlayhead(0);
      } else {
        setProject((p) => ({ ...p, clips: [...p.clips, newClip] }));
        setSelectedClipId(newClip.id);
        showToast("info", `Merged clip: ${meta.filename}`);
      }
    } catch (e) {
      showToast("error", `Failed to load clip: ${String(e)}`);
    }
  };

  useEffect(() => {
    if (!mediaServerPort) return;
    const query = window.location.hash.split("?")[1] || "";
    const params = new URLSearchParams(query);
    const paramPath = params.get("path");
    if (paramPath) {
      loadVideoIntoProject(paramPath, false);
    } else if (project.clips.length === 0 && recordings.length > 0) {
      loadVideoIntoProject(recordings[0].path, false);
    }
    const unlistenOpen = listen<string>("editor-open-file", (ev) => {
      if (ev.payload) {
        loadVideoIntoProject(ev.payload, false);
      }
    });
    return () => {
      unlistenOpen.then((u) => u());
    };
  }, [mediaServerPort]);

  // Keep video preview synchronized when switching clips or scrubbing
  const seekToTimelineTime = async (t: number) => {
    const clamped = Math.max(0, Math.min(t, totalDuration));
    setPlayhead(clamped);
    const span = clipSpans.find((s) => clamped >= s.start && clamped <= s.end);
    if (!span || !videoRef.current) return;
    const localTime =
      span.clip.trim_start + (clamped - span.start) * span.clip.speed;
    const [playable] = await api
      .prepareEditorPreview(span.clip.source_path)
      .catch(() => [span.clip.source_path]);
    const targetUrl = mediaUrl(mediaServerPort, playable);
    if (videoRef.current.src !== targetUrl) {
      setPreviewSrc(targetUrl);
      videoRef.current.src = targetUrl;
    }
    videoRef.current.playbackRate = span.clip.speed;
    videoRef.current.currentTime = localTime;
  };

  const togglePlay = () => {
    if (!videoRef.current || !activeSpan) return;
    if (playing) {
      videoRef.current.pause();
      setPlaying(false);
    } else {
      videoRef.current.playbackRate = activeSpan.clip.speed;
      videoRef.current.muted = project.master_muted || activeSpan.clip.muted;
      videoRef.current.volume = Math.min(
        1,
        project.master_volume * activeSpan.clip.volume
      );
      videoRef.current.play().catch(() => {});
      setPlaying(true);
    }
  };

  const handleVideoTimeUpdate = () => {
    if (!videoRef.current || !activeSpan) return;
    const local = videoRef.current.currentTime;
    const timelinePos =
      activeSpan.start +
      (local - activeSpan.clip.trim_start) / activeSpan.clip.speed;
    setPlayhead(Math.max(0, Math.min(timelinePos, totalDuration)));
    if (local >= activeSpan.clip.trim_end) {
      const idx = clipSpans.findIndex((s) => s.clip.id === activeSpan.clip.id);
      if (idx >= 0 && idx + 1 < clipSpans.length) {
        seekToTimelineTime(clipSpans[idx + 1].start);
      } else {
        videoRef.current.pause();
        setPlaying(false);
      }
    }
  };

  const updateSelectedClip = (patch: Partial<TimelineClip>) => {
    if (!selectedClip) return;
    setProject((p) => ({
      ...p,
      clips: p.clips.map((c) =>
        c.id === selectedClip.id ? { ...c, ...patch } : c
      ),
    }));
  };

  const splitAtPlayhead = () => {
    if (!activeSpan) return;
    const c = activeSpan.clip;
    const splitPoint =
      c.trim_start + (playhead - activeSpan.start) * c.speed;
    if (splitPoint <= c.trim_start + 0.1 || splitPoint >= c.trim_end - 0.1) {
      showToast("warning", "Move the playhead inside the clip before splitting.");
      return;
    }
    const left: TimelineClip = {
      ...c,
      id: `${c.id}-L`,
      trim_end: splitPoint,
    };
    const right: TimelineClip = {
      ...c,
      id: `${c.id}-R-${Date.now()}`,
      trim_start: splitPoint,
    };
    setProject((p) => ({
      ...p,
      clips: p.clips.flatMap((x) => (x.id === c.id ? [left, right] : [x])),
    }));
    setSelectedClipId(right.id);
    showToast("info", "Clip split at playhead");
  };

  const deleteSelectedClip = () => {
    if (!selectedClip) return;
    if (project.clips.length <= 1) {
      showToast("warning", "Cannot remove the only clip on the timeline.");
      return;
    }
    setProject((p) => ({
      ...p,
      clips: p.clips.filter((c) => c.id !== selectedClip.id),
    }));
    setSelectedClipId(null);
  };

  const handleBrowseClip = async (append: boolean) => {
    const selected = await openFileDialog({
      multiple: false,
      filters: [
        {
          name: "Video",
          extensions: ["mp4", "mkv", "webm", "mov", "avi"],
        },
      ],
    });
    if (typeof selected === "string") {
      await loadVideoIntoProject(selected, append);
    }
  };

  const handleBrowseMusic = async () => {
    const selected = await openFileDialog({
      multiple: false,
      filters: [
        {
          name: "Audio",
          extensions: ["mp3", "wav", "aac", "flac", "ogg", "m4a"],
        },
      ],
    });
    if (typeof selected === "string") {
      const label = selected.split("/").pop() || "Music";
      setProject((p) => ({
        ...p,
        bg_music: {
          path: selected,
          label,
          volume: 0.35,
          start_offset: 0,
          fade_in: 1.0,
          fade_out: 1.5,
        },
      }));
      showToast("success", `Added background music: ${label}`);
    }
  };

  const handleExtractAudio = async (fmt: string) => {
    if (!selectedClip) return;
    const outPath = await saveFileDialog({
      defaultPath: `${settings?.default_recording_dir || "."}/extracted_audio.${fmt}`,
    });
    if (!outPath) return;
    try {
      await api.extractAudioFromVideo(selectedClip.source_path, outPath, fmt);
      showToast("success", `Extracted ${fmt.toUpperCase()} audio!`);
    } catch (e) {
      showToast("error", String(e));
    }
  };

  const handleExportProject = async () => {
    if (project.clips.length === 0) return;
    const defaultDir = settings?.default_recording_dir || ".";
    const outPath = await saveFileDialog({
      defaultPath: `${defaultDir}/Edited_${Date.now()}.${exportFormat}`,
    });
    if (!outPath) return;

    setExportProgress(2);
    try {
      const meta = await api.exportEditedVideo(project, {
        output_path: outPath,
        format: exportFormat,
        codec: exportCodec,
        quality: exportQuality,
        fps: null,
        hw_accel: exportHw,
      });
      await refreshLibrary();
      showToast("success", `Export complete: ${meta.filename}`);
    } catch (e) {
      showToast("error", String(e));
    } finally {
      setExportProgress(null);
    }
  };

  const activeTextOverlays = project.text_overlays.filter(
    (t) => playhead >= t.start_time && playhead <= t.end_time
  );
  const activeShapeOverlays = project.shape_overlays.filter(
    (s) => playhead >= s.start_time && playhead <= s.end_time
  );

  return (
    <div className="h-full flex flex-col p-4 gap-3 overflow-hidden">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <h1 className="text-lg font-bold text-white">Video Editor</h1>
          <select
            value=""
            onChange={(e) => {
              if (e.target.value) loadVideoIntoProject(e.target.value, false);
            }}
            className="bg-[#141821] border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-slate-200 max-w-xs"
          >
            <option value="" disabled>
              Open from Library…
            </option>
            {recordings.map((r) => (
              <option key={r.path} value={r.path}>
                {r.filename} ({formatDuration(r.duration_secs)})
              </option>
            ))}
          </select>
          <button
            onClick={() => handleBrowseClip(false)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#141821] hover:bg-[#1c2230] border border-slate-700 text-xs text-slate-200"
          >
            <FolderPlus className="w-3.5 h-3.5 text-cyan-400" />
            Open File
          </button>
          <button
            onClick={() => handleBrowseClip(true)}
            disabled={project.clips.length === 0}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#141821] hover:bg-[#1c2230] border border-slate-700 text-xs text-slate-200 disabled:opacity-40"
          >
            <Plus className="w-3.5 h-3.5 text-blue-400" />
            Merge Clip
          </button>
        </div>

        <div className="flex items-center gap-2">
          {exportProgress !== null && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-300">
              <div className="w-24 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all"
                  style={{ width: `${exportProgress}%` }}
                />
              </div>
              <span className="font-mono">{Math.round(exportProgress)}%</span>
            </div>
          )}
          <button
            disabled={project.clips.length === 0 || exportProgress !== null}
            onClick={handleExportProject}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-slate-950 font-semibold text-xs disabled:opacity-40"
          >
            <Download className="w-4 h-4" />
            Export Video
          </button>
        </div>
      </div>

      {/* Main Middle Area: Preview Monitor + Tools Inspector */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Preview Monitor */}
        <div className="lg:col-span-7 rounded-2xl bg-[#11141c] border border-slate-800/90 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 bg-black relative flex items-center justify-center overflow-hidden p-2">
            {previewSrc ? (
              <div
                className="relative max-h-full max-w-full flex items-center justify-center"
                style={{
                  transform: `rotate(${project.rotation}deg)`,
                }}
              >
                <video
                  ref={videoRef}
                  src={previewSrc}
                  onTimeUpdate={handleVideoTimeUpdate}
                  onEnded={() => setPlaying(false)}
                  className="max-h-[42vh] max-w-full rounded"
                />

                {/* Visual Crop Indicator */}
                {project.crop?.enabled && (
                  <div
                    className="absolute border-2 border-dashed border-cyan-400 bg-cyan-400/10 pointer-events-none"
                    style={{
                      left: `${(project.crop.x / sourceWidth) * 100}%`,
                      top: `${(project.crop.y / sourceHeight) * 100}%`,
                      width: `${(project.crop.width / sourceWidth) * 100}%`,
                      height: `${(project.crop.height / sourceHeight) * 100}%`,
                    }}
                  />
                )}

                {/* Visual Shape Overlays */}
                {activeShapeOverlays.map((s) => (
                  <div
                    key={s.id}
                    className="absolute pointer-events-none"
                    style={{
                      left: `${s.x_pct}%`,
                      top: `${s.y_pct}%`,
                      width: `${s.w_pct}%`,
                      height: `${s.h_pct}%`,
                      border:
                        s.kind === "outline"
                          ? `${s.thickness}px solid ${s.color}`
                          : "none",
                      backgroundColor:
                        s.kind === "rect" ? `${s.color}aa` : "transparent",
                    }}
                  />
                ))}

                {/* Visual Text Overlays */}
                {activeTextOverlays.map((t) => (
                  <div
                    key={t.id}
                    className="absolute pointer-events-none font-semibold px-2 py-0.5 rounded"
                    style={{
                      left: `${t.x_pct}%`,
                      top: `${t.y_pct}%`,
                      color: t.color,
                      fontSize: `${Math.max(12, t.font_size * 0.45)}px`,
                      backgroundColor: t.bg_color ? `${t.bg_color}aa` : "transparent",
                    }}
                  >
                    {t.text}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center text-sm text-slate-500 space-y-2">
                <Film className="w-10 h-10 mx-auto text-slate-700" />
                <p>Select a recording or open a video file to start editing.</p>
              </div>
            )}
          </div>

          {/* Transport Bar */}
          <div className="px-4 py-2.5 bg-[#141821] border-t border-slate-800 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <button
                onClick={togglePlay}
                disabled={project.clips.length === 0}
                className="p-2 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
              >
                {playing ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 fill-current" />
                )}
              </button>
              <span className="text-xs font-mono text-slate-200">
                {formatDuration(playhead)} / {formatDuration(totalDuration)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={splitAtPlayhead}
                disabled={!activeSpan}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 disabled:opacity-40"
                title="Split Clip at Playhead"
              >
                <Scissors className="w-3.5 h-3.5 text-cyan-400" />
                Split
              </button>
              <button
                onClick={deleteSelectedClip}
                disabled={!selectedClip || project.clips.length <= 1}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-500/20 text-xs text-slate-200 hover:text-rose-300 disabled:opacity-40"
                title="Cut / Remove Selected Clip"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Cut
              </button>
              <button
                onClick={() =>
                  setProject((p) => ({ ...p, master_muted: !p.master_muted }))
                }
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300"
              >
                {project.master_muted ? (
                  <VolumeX className="w-4 h-4 text-rose-400" />
                ) : (
                  <Volume2 className="w-4 h-4 text-cyan-400" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Editing Tools Inspector */}
        <div className="lg:col-span-5 rounded-2xl bg-[#141821] border border-slate-800/90 flex flex-col overflow-hidden">
          <div className="grid grid-cols-4 border-b border-slate-800 text-xs font-medium">
            {(
              [
                ["clip", "Clip & Crop"],
                ["overlays", "Text & Shapes"],
                ["audio", "Audio & Music"],
                ["export", "Export"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setToolTab(id)}
                className={`py-2.5 border-b-2 transition-colors ${
                  toolTab === id
                    ? "border-cyan-400 text-cyan-300 bg-cyan-500/5"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-4 overflow-y-auto space-y-4 text-xs flex-1">
            {toolTab === "clip" && (
              <>
                {selectedClip ? (
                  <div className="space-y-3 rounded-xl bg-[#0e1118] border border-slate-800 p-3">
                    <div className="font-semibold text-slate-200 truncate">
                      Selected: {selectedClip.label}
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-400 mb-1">
                          Trim Start (s)
                        </label>
                        <input
                          type="number"
                          step={0.1}
                          min={0}
                          max={selectedClip.trim_end - 0.1}
                          value={Number(selectedClip.trim_start.toFixed(2))}
                          onChange={(e) =>
                            updateSelectedClip({
                              trim_start: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-400 mb-1">
                          Trim End (s)
                        </label>
                        <input
                          type="number"
                          step={0.1}
                          min={selectedClip.trim_start + 0.1}
                          max={selectedClip.source_duration}
                          value={Number(selectedClip.trim_end.toFixed(2))}
                          onChange={(e) =>
                            updateSelectedClip({
                              trim_end: Math.min(
                                selectedClip.source_duration,
                                Number(e.target.value) || selectedClip.source_duration
                              ),
                            })
                          }
                          className="w-full bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-slate-400 mb-1">
                        Playback Speed ({selectedClip.speed}x)
                      </label>
                      <input
                        type="range"
                        min={0.25}
                        max={4}
                        step={0.25}
                        value={selectedClip.speed}
                        onChange={(e) =>
                          updateSelectedClip({ speed: Number(e.target.value) })
                        }
                        className="w-full accent-cyan-400"
                      />
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-500">No clip selected.</p>
                )}

                {/* Crop, Rotate, Resize, Video Fades */}
                <div className="space-y-3 rounded-xl bg-[#0e1118] border border-slate-800 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <Crop className="w-3.5 h-3.5 text-cyan-400" />
                      Crop & Transform
                    </span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <span className="text-slate-400">Enable Crop</span>
                      <input
                        type="checkbox"
                        checked={project.crop?.enabled ?? false}
                        onChange={(e) =>
                          setProject((p) => ({
                            ...p,
                            crop: e.target.checked
                              ? p.crop || {
                                  enabled: true,
                                  x: 0,
                                  y: 0,
                                  width: Math.round(sourceWidth * 0.8),
                                  height: Math.round(sourceHeight * 0.8),
                                }
                              : p.crop
                                ? { ...p.crop, enabled: false }
                                : null,
                          }))
                        }
                        className="accent-cyan-400"
                      />
                    </label>
                  </div>

                  {project.crop?.enabled && (
                    <div className="grid grid-cols-4 gap-2">
                      {(["x", "y", "width", "height"] as const).map((k) => (
                        <div key={k}>
                          <label className="block text-[10px] uppercase text-slate-400 mb-0.5">
                            {k}
                          </label>
                          <input
                            type="number"
                            value={project.crop?.[k] ?? 0}
                            onChange={(e) =>
                              setProject((p) => ({
                                ...p,
                                crop: p.crop
                                  ? { ...p.crop, [k]: Number(e.target.value) || 0 }
                                  : null,
                              }))
                            }
                            className="w-full bg-[#141821] border border-slate-700 rounded px-2 py-1 font-mono"
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() =>
                        setProject((p) => ({
                          ...p,
                          rotation: (p.rotation + 90) % 360,
                        }))
                      }
                      className="flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                    >
                      <RotateCw className="w-3.5 h-3.5 text-cyan-400" />
                      Rotate ({project.rotation}°)
                    </button>
                    <input
                      type="number"
                      placeholder={`W (${sourceWidth})`}
                      value={project.resize_width ?? ""}
                      onChange={(e) =>
                        setProject((p) => ({
                          ...p,
                          resize_width: e.target.value
                            ? Number(e.target.value)
                            : null,
                        }))
                      }
                      className="bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                    />
                    <input
                      type="number"
                      placeholder={`H (${sourceHeight})`}
                      value={project.resize_height ?? ""}
                      onChange={(e) =>
                        setProject((p) => ({
                          ...p,
                          resize_height: e.target.value
                            ? Number(e.target.value)
                            : null,
                        }))
                      }
                      className="bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">
                        Video Fade In (s)
                      </label>
                      <input
                        type="number"
                        step={0.25}
                        min={0}
                        max={10}
                        value={project.video_fade_in}
                        onChange={(e) =>
                          setProject((p) => ({
                            ...p,
                            video_fade_in: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">
                        Video Fade Out (s)
                      </label>
                      <input
                        type="number"
                        step={0.25}
                        min={0}
                        max={10}
                        value={project.video_fade_out}
                        onChange={(e) =>
                          setProject((p) => ({
                            ...p,
                            video_fade_out: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            {toolTab === "overlays" && (
              <div className="space-y-4">
                <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-3 space-y-2.5">
                  <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Type className="w-3.5 h-3.5 text-cyan-400" />
                    Add Text Overlay (at Playhead {formatDuration(playhead)})
                  </div>
                  <div className="flex gap-2">
                    <input
                      value={newText}
                      onChange={(e) => setNewText(e.target.value)}
                      className="flex-1 bg-[#141821] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white"
                    />
                    <input
                      type="color"
                      value={newTextColor}
                      onChange={(e) => setNewTextColor(e.target.value)}
                      className="w-9 h-8 bg-transparent border border-slate-700 rounded"
                    />
                    <button
                      onClick={() =>
                        setProject((p) => ({
                          ...p,
                          text_overlays: [
                            ...p.text_overlays,
                            {
                              id: `txt-${Date.now()}`,
                              text: newText || "Text",
                              x_pct: 10,
                              y_pct: 12,
                              font_size: 38,
                              color: newTextColor,
                              bg_color: "#0e1015",
                              start_time: Number(playhead.toFixed(2)),
                              end_time: Number(
                                Math.min(totalDuration || 10, playhead + 4).toFixed(2)
                              ),
                            },
                          ],
                        }))
                      }
                      className="px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 font-semibold"
                    >
                      Add
                    </button>
                  </div>
                  {project.text_overlays.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between bg-[#141821] px-2.5 py-1.5 rounded-lg border border-slate-800"
                    >
                      <span className="truncate text-slate-200">
                        &ldquo;{t.text}&rdquo; ({t.start_time}s–{t.end_time}s)
                      </span>
                      <button
                        onClick={() =>
                          setProject((p) => ({
                            ...p,
                            text_overlays: p.text_overlays.filter(
                              (x) => x.id !== t.id
                            ),
                          }))
                        }
                        className="text-rose-400 hover:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-3 space-y-2.5">
                  <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Square className="w-3.5 h-3.5 text-blue-400" />
                    Add Highlight Shape
                  </div>
                  <div className="flex gap-2 items-center">
                    <input
                      type="color"
                      value={newShapeColor}
                      onChange={(e) => setNewShapeColor(e.target.value)}
                      className="w-9 h-8 bg-transparent border border-slate-700 rounded"
                    />
                    <button
                      onClick={() =>
                        setProject((p) => ({
                          ...p,
                          shape_overlays: [
                            ...p.shape_overlays,
                            {
                              id: `shp-${Date.now()}`,
                              kind: "outline",
                              x_pct: 25,
                              y_pct: 25,
                              w_pct: 30,
                              h_pct: 25,
                              color: newShapeColor,
                              thickness: 4,
                              start_time: Number(playhead.toFixed(2)),
                              end_time: Number(
                                Math.min(totalDuration || 10, playhead + 4).toFixed(2)
                              ),
                            },
                          ],
                        }))
                      }
                      className="px-3 py-1.5 rounded-lg bg-blue-500 text-white font-semibold"
                    >
                      Add Highlight Box
                    </button>
                  </div>
                  {project.shape_overlays.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between bg-[#141821] px-2.5 py-1.5 rounded-lg border border-slate-800"
                    >
                      <span className="text-slate-200">
                        Box ({s.start_time}s–{s.end_time}s)
                      </span>
                      <button
                        onClick={() =>
                          setProject((p) => ({
                            ...p,
                            shape_overlays: p.shape_overlays.filter(
                              (x) => x.id !== s.id
                            ),
                          }))
                        }
                        className="text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {toolTab === "audio" && (
              <div className="space-y-3">
                <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">
                      Master Audio
                    </span>
                    <span className="font-mono text-slate-400">
                      {Math.round(project.master_volume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2.5}
                    step={0.05}
                    value={project.master_volume}
                    onChange={(e) =>
                      setProject((p) => ({
                        ...p,
                        master_volume: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-cyan-400"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-slate-400 mb-1">
                        Audio Fade In (s)
                      </label>
                      <input
                        type="number"
                        step={0.25}
                        min={0}
                        value={project.audio_fade_in}
                        onChange={(e) =>
                          setProject((p) => ({
                            ...p,
                            audio_fade_in: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-400 mb-1">
                        Audio Fade Out (s)
                      </label>
                      <input
                        type="number"
                        step={0.25}
                        min={0}
                        value={project.audio_fade_out}
                        onChange={(e) =>
                          setProject((p) => ({
                            ...p,
                            audio_fade_out: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-full bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <Music className="w-3.5 h-3.5 text-emerald-400" />
                      Background Music
                    </span>
                    <button
                      onClick={handleBrowseMusic}
                      className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300"
                    >
                      {project.bg_music ? "Replace Track" : "Add Music"}
                    </button>
                  </div>
                  {project.bg_music && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-slate-300">
                        <span className="truncate">{project.bg_music.label}</span>
                        <button
                          onClick={() =>
                            setProject((p) => ({ ...p, bg_music: null }))
                          }
                          className="text-rose-400"
                        >
                          Remove
                        </button>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1.5}
                        step={0.05}
                        value={project.bg_music.volume}
                        onChange={(e) =>
                          setProject((p) => ({
                            ...p,
                            bg_music: p.bg_music
                              ? { ...p.bg_music, volume: Number(e.target.value) }
                              : null,
                          }))
                        }
                        className="w-full accent-emerald-400"
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-3 space-y-2">
                  <div className="font-semibold text-slate-200">
                    Extract Audio Track
                  </div>
                  <div className="flex gap-2">
                    {["mp3", "wav", "aac", "flac"].map((fmt) => (
                      <button
                        key={fmt}
                        disabled={!selectedClip}
                        onClick={() => handleExtractAudio(fmt)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 uppercase font-mono text-slate-200 disabled:opacity-40"
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {toolTab === "export" && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-400 mb-1">Format</label>
                    <select
                      value={exportFormat}
                      onChange={(e) =>
                        setExportFormat(e.target.value as OutputFormat)
                      }
                      className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 uppercase"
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
                    <label className="block text-slate-400 mb-1">Codec</label>
                    <select
                      value={exportCodec}
                      onChange={(e) =>
                        setExportCodec(e.target.value as VideoCodec)
                      }
                      className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 uppercase"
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
                      value={exportQuality}
                      onChange={(e) =>
                        setExportQuality(e.target.value as QualityPreset)
                      }
                      className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 capitalize"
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
                    <label className="block text-slate-400 mb-1">HW Accel</label>
                    <select
                      value={exportHw}
                      onChange={(e) =>
                        setExportHw(e.target.value as HardwareAccel)
                      }
                      className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2 uppercase"
                    >
                      <option value="auto">Auto</option>
                      <option value="none">CPU</option>
                      <option value="nvenc">NVENC</option>
                      <option value="vaapi">VAAPI</option>
                    </select>
                  </div>
                </div>

                <div className="rounded-xl bg-[#0e1118] border border-slate-800 p-3 space-y-2">
                  <div className="font-semibold text-slate-200">
                    Export Selected Segment Range (Optional)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step={0.1}
                      placeholder="Start (s)"
                      value={project.export_range_start ?? ""}
                      onChange={(e) =>
                        setProject((p) => ({
                          ...p,
                          export_range_start: e.target.value
                            ? Number(e.target.value)
                            : null,
                        }))
                      }
                      className="bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                    />
                    <input
                      type="number"
                      step={0.1}
                      placeholder="End (s)"
                      value={project.export_range_end ?? ""}
                      onChange={(e) =>
                        setProject((p) => ({
                          ...p,
                          export_range_end: e.target.value
                            ? Number(e.target.value)
                            : null,
                        }))
                      }
                      className="bg-[#141821] border border-slate-700 rounded-lg px-2 py-1.5 font-mono"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Multi-Track Timeline */}
      <div className="h-52 shrink-0 rounded-2xl bg-[#12161f] border border-slate-800/90 flex flex-col overflow-hidden">
        <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between text-xs">
          <div className="flex items-center gap-3">
            <span className="font-semibold text-slate-300">Timeline</span>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, totalDuration)}
              step={0.05}
              value={playhead}
              onChange={(e) => seekToTimelineTime(Number(e.target.value))}
              className="w-64 accent-cyan-400"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}
              className="p-1 rounded bg-slate-800 text-slate-300"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-slate-400 w-10 text-center">
              {zoom.toFixed(1)}x
            </span>
            <button
              onClick={() => setZoom((z) => Math.min(4, z + 0.25))}
              className="p-1 rounded bg-slate-800 text-slate-300"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-x-auto overflow-y-hidden p-3 space-y-2 relative">
          <div
            className="space-y-2 relative"
            style={{ width: `${Math.max(100, zoom * 100)}%` }}
          >
            {/* Playhead cursor */}
            {totalDuration > 0 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-cyan-400 z-20 pointer-events-none"
                style={{ left: `${(playhead / totalDuration) * 100}%` }}
              />
            )}

            {/* Video Track */}
            <div className="h-12 rounded-xl bg-[#0b0e14] border border-slate-800 flex items-center gap-1 p-1">
              {clipSpans.map((span) => {
                const widthPct =
                  totalDuration > 0 ? (span.dur / totalDuration) * 100 : 100;
                const sel = selectedClip?.id === span.clip.id;
                return (
                  <button
                    key={span.clip.id}
                    onClick={() => {
                      setSelectedClipId(span.clip.id);
                      seekToTimelineTime(span.start);
                    }}
                    style={{ width: `${widthPct}%` }}
                    className={`h-full rounded-lg px-2.5 text-left truncate text-xs border transition-colors ${
                      sel
                        ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                        : "bg-slate-800/80 border-slate-700 text-slate-200"
                    }`}
                  >
                    {span.clip.label} ({formatDuration(span.dur)})
                  </button>
                );
              })}
            </div>

            {/* Audio Waveform Track */}
            <div className="h-12 rounded-xl bg-[#0b0e14] border border-slate-800 px-2 flex items-center gap-0.5 overflow-hidden">
              {waveform.length > 0 ? (
                waveform.map((pk, idx) => (
                  <div
                    key={idx}
                    className="flex-1 bg-emerald-400/70 rounded-full"
                    style={{
                      height: `${Math.max(8, Math.round(pk * 100))}%`,
                    }}
                  />
                ))
              ) : (
                <span className="text-[11px] text-slate-600">
                  Audio waveform
                </span>
              )}
            </div>

            {/* Background Music / Overlay Summary Track */}
            <div className="h-7 rounded-lg bg-[#0b0e14] border border-slate-800/70 px-3 flex items-center gap-4 text-[11px] text-slate-400">
              <span>
                Overlays: {project.text_overlays.length} text,{" "}
                {project.shape_overlays.length} shapes
              </span>
              <span>
                Music:{" "}
                {project.bg_music ? project.bg_music.label : "None attached"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

