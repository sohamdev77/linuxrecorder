import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import {
  AppWindow,
  Camera,
  Clipboard,
  Crop,
  FolderOpen,
  Monitor,
  Trash2,
  X,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { api, formatBytes, mediaUrl } from "../lib/tauri";
import type { CaptureMode, RegionRect, ScreenshotEntry } from "../types";

export function ScreenshotsPage() {
  const {
    screenshots,
    monitors,
    windows,
    mediaServerPort,
    refreshLibrary,
    showToast,
  } = useAppStore();

  const [format, setFormat] = useState<"png" | "jpg" | "webp">("png");
  const [copyClipboard, setCopyClipboard] = useState(true);
  const [selectedMonitor, setSelectedMonitor] = useState<string>("");
  const [selectedWindow, setSelectedWindow] = useState<string>("");
  const [capturing, setCapturing] = useState(false);
  const [preview, setPreview] = useState<ScreenshotEntry | null>(null);

  useEffect(() => {
    const unlistenPromise = listen<{ region: RegionRect; purpose: string }>(
      "region-selected",
      async (ev) => {
        if (ev.payload.purpose === "screenshot") {
          setCapturing(true);
          try {
            const shot = await api.captureScreenshot({
              mode: "region",
              monitorName: null,
              windowId: null,
              region: ev.payload.region,
              format,
              copyToClipboard: copyClipboard,
            });
            await refreshLibrary();
            showToast("success", `Saved screenshot: ${shot.filename}`);
          } catch (e) {
            showToast("error", String(e));
          } finally {
            setCapturing(false);
          }
        }
      }
    );
    return () => {
      unlistenPromise.then((u) => u());
    };
  }, [format, copyClipboard]);

  const takeShot = async (mode: CaptureMode) => {
    if (mode === "region") {
      await api.openRegionSelector("screenshot");
      return;
    }
    setCapturing(true);
    try {
      const shot = await api.captureScreenshot({
        mode,
        monitorName: selectedMonitor || monitors[0]?.name || null,
        windowId: selectedWindow || null,
        region: null,
        format,
        copyToClipboard: copyClipboard,
      });
      await refreshLibrary();
      showToast(
        "success",
        `Screenshot saved${copyClipboard ? " & copied to clipboard" : ""}: ${shot.filename}`
      );
    } catch (e) {
      showToast("error", String(e));
    } finally {
      setCapturing(false);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Screenshots</h1>
          <p className="text-xs text-slate-400">
            Capture full screen, selected window, or custom region in PNG, JPG,
            or WebP
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={format}
            onChange={(e) => setFormat(e.target.value as typeof format)}
            className="bg-[#141821] border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-100 uppercase"
          >
            <option value="png">PNG</option>
            <option value="jpg">JPG</option>
            <option value="webp">WebP</option>
          </select>

          <label className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#141821] border border-slate-700 text-xs text-slate-200 cursor-pointer">
            <Clipboard className="w-3.5 h-3.5 text-cyan-400" />
            <span>Copy to Clipboard</span>
            <input
              type="checkbox"
              checked={copyClipboard}
              onChange={(e) => setCopyClipboard(e.target.checked)}
              className="accent-cyan-400"
            />
          </label>
        </div>
      </div>

      {/* Capture Actions */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Monitor className="w-4 h-4 text-cyan-400" />
            Full Screen
          </div>
          <select
            value={selectedMonitor || monitors[0]?.name || ""}
            onChange={(e) => setSelectedMonitor(e.target.value)}
            className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200"
          >
            {monitors.map((m) => (
              <option key={m.id} value={m.name}>
                {m.name} ({m.width}×{m.height})
              </option>
            ))}
          </select>
          <button
            disabled={capturing}
            onClick={() => takeShot("fullscreen")}
            className="w-full py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2"
          >
            <Camera className="w-4 h-4" />
            Capture Full Screen
          </button>
        </div>

        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <AppWindow className="w-4 h-4 text-blue-400" />
            Selected Window
          </div>
          <select
            value={selectedWindow}
            onChange={(e) => setSelectedWindow(e.target.value)}
            className="w-full bg-[#0e1118] border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200"
          >
            <option value="">Portal Window Picker / Active</option>
            {windows.map((w) => (
              <option key={w.id} value={w.id}>
                {w.title}
              </option>
            ))}
          </select>
          <button
            disabled={capturing}
            onClick={() => takeShot("window")}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center justify-center gap-2"
          >
            <Camera className="w-4 h-4" />
            Capture Window
          </button>
        </div>

        <div className="rounded-2xl bg-[#141821] border border-slate-800/90 p-5 space-y-3 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Crop className="w-4 h-4 text-emerald-400" />
              Custom Region
            </div>
            <p className="text-xs text-slate-400 mt-1.5">
              Draw, resize, and snap a custom rectangle anywhere on your
              desktop.
            </p>
          </div>
          <button
            disabled={capturing}
            onClick={() => takeShot("region")}
            className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs flex items-center justify-center gap-2"
          >
            <Crop className="w-4 h-4" />
            Select & Capture Region
          </button>
        </div>
      </div>

      {/* Gallery */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {screenshots.map((s) => (
          <div
            key={s.path}
            className="rounded-2xl bg-[#141821] border border-slate-800/90 overflow-hidden flex flex-col"
          >
            <div
              onClick={() => setPreview(s)}
              className="aspect-video bg-slate-950 cursor-pointer overflow-hidden"
            >
              {mediaServerPort ? (
                <img
                  src={mediaUrl(mediaServerPort, s.path)}
                  alt={s.filename}
                  className="w-full h-full object-cover hover:scale-105 transition-transform"
                />
              ) : null}
            </div>
            <div className="p-3 space-y-2">
              <div className="text-xs font-semibold text-slate-100 truncate">
                {s.filename}
              </div>
              <div className="text-[11px] text-slate-400">
                {s.width}×{s.height} · {formatBytes(s.size_bytes)} ·{" "}
                {s.format.toUpperCase()}
              </div>
              <div className="flex gap-1.5 pt-1">
                <button
                  onClick={() => api.openFileLocation(s.path)}
                  className="flex-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center justify-center gap-1"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Folder
                </button>
                <button
                  onClick={async () => {
                    await api.deleteMediaFile(s.path);
                    await refreshLibrary();
                  }}
                  className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {preview && (
        <div className="fixed inset-0 bg-black/85 flex items-center justify-center z-50 p-6">
          <div className="max-w-5xl w-full rounded-2xl bg-[#141821] border border-slate-700 overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
              <span className="text-sm font-semibold text-white">
                {preview.filename}
              </span>
              <button
                onClick={() => setPreview(null)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={mediaUrl(mediaServerPort, preview.path)}
              alt={preview.filename}
              className="w-full max-h-[75vh] object-contain bg-black"
            />
          </div>
        </div>
      )}
    </div>
  );
}

