import { useMemo, useState } from "react";
import {
  Download,
  Edit3,
  FolderOpen,
  Play,
  RefreshCw,
  Scissors,
  Search,
  Trash2,
  Volume2,
  X,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { api, formatBytes, formatDuration, mediaUrl } from "../lib/tauri";
import type { MediaMetadata, OutputFormat, VideoCodec } from "../types";

export function RecordingsPage() {
  const {
    recordings,
    mediaServerPort,
    refreshLibrary,
    openInEditor,
    showToast,
  } = useAppStore();

  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"newest" | "oldest" | "largest" | "smallest">(
    "newest"
  );
  const [previewItem, setPreviewItem] = useState<MediaMetadata | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>("");
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [exportItem, setExportItem] = useState<MediaMetadata | null>(null);
  const [exportFmt, setExportFmt] = useState<OutputFormat>("mp4");
  const [exportCodec, setExportCodec] = useState<VideoCodec>("h264");
  const [exporting, setExporting] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = recordings.filter((r) =>
      r.filename.toLowerCase().includes(q)
    );
    list.sort((a, b) => {
      if (sortBy === "oldest") return a.created_at.localeCompare(b.created_at);
      if (sortBy === "largest") return b.size_bytes - a.size_bytes;
      if (sortBy === "smallest") return a.size_bytes - b.size_bytes;
      return b.created_at.localeCompare(a.created_at);
    });
    return list;
  }, [recordings, query, sortBy]);

  const openPreview = async (item: MediaMetadata) => {
    try {
      const [playable] = await api.prepareEditorPreview(item.path);
      setPreviewItem(item);
      setPreviewUrl(mediaUrl(mediaServerPort, playable));
    } catch (e) {
      showToast("error", String(e));
    }
  };

  const handleRename = async (oldPath: string) => {
    if (!renameText.trim()) return;
    try {
      await api.renameMediaFile(oldPath, renameText);
      setRenamingPath(null);
      await refreshLibrary();
      showToast("success", "Recording renamed");
    } catch (e) {
      showToast("error", String(e));
    }
  };

  const handleDelete = async (item: MediaMetadata) => {
    try {
      await api.deleteMediaFile(item.path);
      await refreshLibrary();
      showToast("info", `Deleted ${item.filename}`);
    } catch (e) {
      showToast("error", String(e));
    }
  };

  const handleQuickExport = async () => {
    if (!exportItem) return;
    setExporting(true);
    try {
      const base = exportItem.path.replace(/\.[^.]+$/, "");
      const outPath = `${base}_exported.${exportFmt}`;
      await api.transcodeRecording(exportItem.path, {
        output_path: outPath,
        format: exportFmt,
        codec: exportCodec,
        quality: "high",
        fps: null,
        hw_accel: "auto",
      });
      setExportItem(null);
      await refreshLibrary();
      showToast("success", `Exported ${exportFmt.toUpperCase()} copy`);
    } catch (e) {
      showToast("error", String(e));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Recording Library</h1>
          <p className="text-xs text-slate-400">
            {recordings.length} recordings stored in your library
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Search recordings…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-9 pr-3 py-2 rounded-xl bg-[#141821] border border-slate-700/80 text-xs text-slate-100 w-56 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="bg-[#141821] border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-slate-200"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="largest">Largest Size</option>
            <option value="smallest">Smallest Size</option>
          </select>

          <button
            onClick={() => refreshLibrary()}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#141821] hover:bg-[#1c2230] border border-slate-700/80 text-xs text-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-800 p-12 text-center text-sm text-slate-500">
          No recordings match your filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((item) => (
            <div
              key={item.path}
              className="rounded-2xl bg-[#141821] border border-slate-800/90 overflow-hidden flex flex-col"
            >
              <div
                onClick={() => openPreview(item)}
                className="aspect-video bg-slate-950 relative group cursor-pointer overflow-hidden"
              >
                {item.thumbnail_path && mediaServerPort ? (
                  <img
                    src={mediaUrl(mediaServerPort, item.thumbnail_path)}
                    alt={item.filename}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-600">
                    <Play className="w-10 h-10" />
                  </div>
                )}
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <span className="p-3 rounded-full bg-cyan-500 text-slate-950 shadow-lg">
                    <Play className="w-5 h-5 fill-current" />
                  </span>
                </div>
                <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-black/75 text-[11px] font-mono text-white">
                  {formatDuration(item.duration_secs)}
                </span>
              </div>

              <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                <div>
                  {renamingPath === item.path ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        autoFocus
                        value={renameText}
                        onChange={(e) => setRenameText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleRename(item.path);
                          if (e.key === "Escape") setRenamingPath(null);
                        }}
                        className="flex-1 bg-[#0e1118] border border-cyan-500 rounded-lg px-2 py-1 text-xs text-white"
                      />
                      <button
                        onClick={() => handleRename(item.path)}
                        className="px-2 py-1 rounded bg-cyan-500 text-slate-950 text-xs font-semibold"
                      >
                        Save
                      </button>
                    </div>
                  ) : (
                    <div className="text-sm font-semibold text-slate-100 truncate">
                      {item.filename}
                    </div>
                  )}

                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-slate-400">
                    <span>
                      {item.width}×{item.height} · {Math.round(item.fps)}fps
                    </span>
                    <span>•</span>
                    <span>{formatBytes(item.size_bytes)}</span>
                    <span>•</span>
                    <span className="inline-flex items-center gap-1 text-cyan-300">
                      <Volume2 className="w-3 h-3" />
                      {item.audio_streams.length} audio track
                      {item.audio_streams.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {item.created_at}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-2 border-t border-slate-800/80">
                  <button
                    onClick={() => openInEditor(item.path)}
                    className="flex-1 flex items-center justify-center gap-1.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-xs font-medium text-cyan-300"
                  >
                    <Scissors className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    onClick={() => setExportItem(item)}
                    title="Export / Transcode"
                    className="p-2 rounded-lg bg-slate-800/70 hover:bg-slate-800 text-slate-300"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => {
                      setRenamingPath(item.path);
                      setRenameText(item.filename.replace(/\.[^.]+$/, ""));
                    }}
                    title="Rename"
                    className="p-2 rounded-lg bg-slate-800/70 hover:bg-slate-800 text-slate-300"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => api.openFileLocation(item.path)}
                    title="Open Folder"
                    className="p-2 rounded-lg bg-slate-800/70 hover:bg-slate-800 text-slate-300"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(item)}
                    title="Delete"
                    className="p-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Video Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-6">
          <div className="w-full max-w-4xl rounded-2xl bg-[#141821] border border-slate-700 overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
              <div className="text-sm font-semibold text-white truncate">
                {previewItem.filename}
              </div>
              <button
                onClick={() => setPreviewItem(null)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <video
              src={previewUrl}
              controls
              autoPlay
              className="w-full max-h-[70vh] bg-black"
            />
          </div>
        </div>
      )}

      {/* Quick Export Modal */}
      {exportItem && (
        <div className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#141821] border border-slate-700 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">
              Export Recording: {exportItem.filename}
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Format</label>
                <select
                  value={exportFmt}
                  onChange={(e) => setExportFmt(e.target.value as OutputFormat)}
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2"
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
                  onChange={(e) => setExportCodec(e.target.value as VideoCodec)}
                  className="w-full bg-[#0e1118] border border-slate-700 rounded-lg px-2.5 py-2"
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
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setExportItem(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                disabled={exporting}
                onClick={handleQuickExport}
                className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-semibold text-xs"
              >
                {exporting ? "Exporting…" : "Export"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

