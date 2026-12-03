import { useEffect } from "react";
import { X } from "lucide-react";
import { useAppStore } from "./store/useAppStore";
import { Sidebar } from "./components/Sidebar";
import { HomePage } from "./pages/HomePage";
import { RecorderPage } from "./pages/RecorderPage";
import { EditorPage } from "./pages/EditorPage";
import { RecordingsPage } from "./pages/RecordingsPage";
import { ScreenshotsPage } from "./pages/ScreenshotsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { ControllerOverlay } from "./components/ControllerOverlay";
import { RegionSelectorOverlay } from "./components/RegionSelectorOverlay";

export function App() {
  const hash = window.location.hash;
  if (hash.startsWith("#/controller")) {
    return <ControllerOverlay />;
  }
  if (hash.startsWith("#/region-selector")) {
    return <RegionSelectorOverlay />;
  }

  return <MainApp />;
}

function MainApp() {
  const { activePage, init, toasts, dismissToast } = useAppStore();

  useEffect(() => {
    init();
  }, [init]);

  return (
    <div className="h-screen w-screen flex bg-[#0e1015] text-slate-100 overflow-hidden">
      <Sidebar />

      <main className="flex-1 min-w-0 h-full overflow-y-auto bg-[#0e1015]">
        {activePage === "home" && <HomePage />}
        {activePage === "recorder" && <RecorderPage />}
        {activePage === "editor" && <EditorPage />}
        {activePage === "recordings" && <RecordingsPage />}
        {activePage === "screenshots" && <ScreenshotsPage />}
        {activePage === "settings" && <SettingsPage />}
      </main>

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-start justify-between gap-3 px-4 py-3 rounded-xl border shadow-xl text-xs ${
              t.kind === "error"
                ? "bg-rose-950/95 border-rose-500/50 text-rose-200"
                : t.kind === "warning"
                  ? "bg-amber-950/95 border-amber-500/50 text-amber-200"
                  : t.kind === "success"
                    ? "bg-emerald-950/95 border-emerald-500/50 text-emerald-200"
                    : "bg-[#171c26]/95 border-cyan-500/40 text-slate-200"
            }`}
          >
            <span className="leading-relaxed">{t.message}</span>
            <button
              onClick={() => dismissToast(t.id)}
              className="text-slate-400 hover:text-white shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;

