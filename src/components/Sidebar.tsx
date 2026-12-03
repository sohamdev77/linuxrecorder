import {
  Camera,
  Film,
  FolderOpen,
  Home,
  Radio,
  Scissors,
  Settings,
  SlidersHorizontal,
} from "lucide-react";
import { useAppStore, type NavPage } from "../store/useAppStore";
import { api, formatDuration } from "../lib/tauri";

const NAV_ITEMS: { id: NavPage; label: string; icon: typeof Home }[] = [
  { id: "home", label: "Home", icon: Home },
  { id: "recorder", label: "Recorder", icon: Radio },
  { id: "editor", label: "Editor", icon: Scissors },
  { id: "recordings", label: "Recordings", icon: Film },
  { id: "screenshots", label: "Screenshots", icon: Camera },
  { id: "settings", label: "Settings", icon: Settings },
];

export function Sidebar() {
  const { activePage, setPage, recordingStatus, diagnostics, showToast } =
    useAppStore();

  const isRec = recordingStatus.state === "recording";
  const isPaused = recordingStatus.state === "paused";

  return (
    <aside className="w-60 shrink-0 bg-[#12151c] border-r border-slate-800/80 flex flex-col justify-between p-3">
      <div className="space-y-5">
        {/* Brand */}
        <div className="flex items-center gap-3 px-2 pt-1">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400/20 to-blue-500/20 border border-cyan-500/40 flex items-center justify-center shadow-inner">
            <span className="w-3.5 h-3.5 rounded-full bg-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.8)]" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-100">
              Linux Recorder
            </div>
            <div className="text-[11px] text-slate-400">
              {diagnostics?.display_server === "wayland"
                ? "Wayland · PipeWire"
                : diagnostics?.display_server === "x11"
                  ? "X11 · x11grab"
                  : "Detecting session…"}
            </div>
          </div>
        </div>

        {/* Navigation */}
        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setPage(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 shadow-sm"
                    : "text-slate-400 hover:text-slate-200 hover:bg-slate-800/50 border border-transparent"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Bottom quick status + Floating Controller button */}
      <div className="space-y-2.5">
        {(isRec || isPaused) && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 space-y-1">
            <div className="flex items-center justify-between text-xs font-medium">
              <span className="flex items-center gap-1.5 text-rose-300">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isRec ? "bg-rose-500 animate-pulse" : "bg-amber-400"
                  }`}
                />
                {isRec ? "Recording" : "Paused"}
              </span>
              <span className="font-mono text-slate-200">
                {formatDuration(recordingStatus.elapsed_ms / 1000)}
              </span>
            </div>
            {recordingStatus.controller_exclusion_note && (
              <p className="text-[11px] text-slate-400 leading-snug">
                {recordingStatus.controller_exclusion_note}
              </p>
            )}
          </div>
        )}

        <button
          onClick={() =>
            api
              .openFloatingController()
              .catch((e) => showToast("error", String(e)))
          }
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-[#191e29] hover:bg-[#222938] border border-slate-700/70 text-xs font-medium text-slate-200 transition-colors"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-400" />
          Floating Controller
        </button>

        <button
          onClick={() => {
            const dir = useAppStore.getState().settings?.default_recording_dir;
            if (dir) api.openFileLocation(dir).catch(() => {});
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-transparent hover:bg-slate-800/40 border border-slate-800/80 text-xs text-slate-400 hover:text-slate-200 transition-colors"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          Open Output Folder
        </button>
      </div>
    </aside>
  );
}

