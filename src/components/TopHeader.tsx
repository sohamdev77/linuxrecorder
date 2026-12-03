import { useState } from "react";
import {
  Camera,
  Film,
  Home,
  Menu,
  Moon,
  Scissors,
  Settings,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { useAppStore, type NavPage } from "../store/useAppStore";
import { api, formatDuration } from "../lib/tauri";
import { LogoMark } from "./LogoMark";

export function TopHeader() {
  const {
    activePage,
    setPage,
    theme,
    toggleTheme,
    recordingStatus,
    openInEditor,
    settings,
    showToast,
  } = useAppStore();
  const [menuOpen, setMenuOpen] = useState(false);

  const isRec = recordingStatus.state === "recording";
  const isPaused = recordingStatus.state === "paused";
  const isLight = theme === "light";

  const go = (page: NavPage) => {
    setPage(page);
    setMenuOpen(false);
  };

  return (
    <header
      className={`h-14 shrink-0 px-5 border-b flex items-center justify-between relative z-30 ${
        isLight
          ? "bg-white border-slate-200 text-slate-900"
          : "bg-[#12161f] border-slate-800/90 text-slate-100"
      }`}
    >
      <button
        onClick={() => go("dashboard")}
        className="flex items-center gap-2.5 text-left focus:outline-none"
      >
        <LogoMark size={30} />
        <div>
          <div className="text-sm font-bold tracking-tight leading-none">
            Linux Recorder
          </div>
          {activePage !== "dashboard" && (
            <div className="text-[11px] text-slate-400 mt-0.5 capitalize">
              {activePage}
            </div>
          )}
        </div>
      </button>

      <div className="flex items-center gap-2">
        {(isRec || isPaused) && (
          <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/40 text-xs font-mono text-rose-400">
            <span
              className={`w-2 h-2 rounded-full ${
                isRec ? "bg-rose-500 animate-pulse" : "bg-amber-400"
              }`}
            />
            {formatDuration(recordingStatus.elapsed_ms / 1000)}
          </div>
        )}

        <button
          onClick={() => toggleTheme()}
          className={`p-2 rounded-xl border transition-colors ${
            isLight
              ? "border-slate-200 hover:bg-slate-100 text-slate-700"
              : "border-slate-800 hover:bg-slate-800 text-slate-300"
          }`}
          title={isLight ? "Switch to Dark Theme" : "Switch to Light Theme"}
        >
          {isLight ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
        </button>

        <button
          onClick={() => setMenuOpen((o) => !o)}
          aria-label="Open menu"
          className={`p-2 rounded-xl border transition-colors ${
            isLight
              ? "border-slate-200 hover:bg-slate-100 text-slate-800"
              : "border-slate-800 hover:bg-slate-800 text-slate-200"
          }`}
        >
          {menuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
        </button>
      </div>

      {/* Hamburger Dropdown Menu */}
      {menuOpen && (
        <>
          <div
            onClick={() => setMenuOpen(false)}
            className="fixed inset-0 z-40"
          />
          <div
            className={`absolute right-5 top-13 w-64 rounded-2xl border shadow-2xl p-2 z-50 space-y-1 text-xs ${
              isLight
                ? "bg-white border-slate-200 text-slate-800"
                : "bg-[#151a24] border-slate-700/90 text-slate-200"
            }`}
          >
            <button
              onClick={() => go("dashboard")}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium ${
                activePage === "dashboard"
                  ? "bg-sky-500/15 text-sky-400"
                  : isLight
                    ? "hover:bg-slate-100"
                    : "hover:bg-slate-800/70"
              }`}
            >
              <Home className="w-4 h-4" />
              Recording Dashboard
            </button>

            <button
              onClick={() => {
                setMenuOpen(false);
                useAppStore.getState().refreshLibrary();
                go("recordings");
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium ${
                activePage === "recordings"
                  ? "bg-sky-500/15 text-sky-400"
                  : isLight
                    ? "hover:bg-slate-100"
                    : "hover:bg-slate-800/70"
              }`}
            >
              <Film className="w-4 h-4" />
              Recording Library
            </button>

            <button
              onClick={() => {
                setMenuOpen(false);
                openInEditor(null).catch((e) => showToast("error", String(e)));
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl font-medium ${
                isLight ? "hover:bg-slate-100" : "hover:bg-slate-800/70"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Scissors className="w-4 h-4 text-sky-400" />
                Video Editor
              </span>
              <span className="text-[10px] text-slate-400">Separate Window</span>
            </button>

            <button
              onClick={() => {
                setMenuOpen(false);
                useAppStore.getState().refreshLibrary();
                go("screenshots");
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium ${
                activePage === "screenshots"
                  ? "bg-sky-500/15 text-sky-400"
                  : isLight
                    ? "hover:bg-slate-100"
                    : "hover:bg-slate-800/70"
              }`}
            >
              <Camera className="w-4 h-4" />
              Screenshots
            </button>

            <button
              onClick={() => {
                setMenuOpen(false);
                api
                  .toggleFloatingController()
                  .catch((e) => showToast("error", String(e)));
              }}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl font-medium ${
                isLight ? "hover:bg-slate-100" : "hover:bg-slate-800/70"
              }`}
            >
              <span className="flex items-center gap-2.5">
                <SlidersHorizontal className="w-4 h-4" />
                Floating Controller
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                {settings?.shortcuts.toggle_controller || "Ctrl+Shift+R"}
              </span>
            </button>

            <div
              className={`my-1 border-t ${
                isLight ? "border-slate-200" : "border-slate-800"
              }`}
            />

            <button
              onClick={() => {
                setMenuOpen(false);
                useAppStore.getState().refreshDiagnostics();
                go("settings");
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl font-medium ${
                activePage === "settings"
                  ? "bg-sky-500/15 text-sky-400"
                  : isLight
                    ? "hover:bg-slate-100"
                    : "hover:bg-slate-800/70"
              }`}
            >
              <Settings className="w-4 h-4" />
              Settings & Shortcuts
            </button>
          </div>
        </>
      )}
    </header>
  );
}

