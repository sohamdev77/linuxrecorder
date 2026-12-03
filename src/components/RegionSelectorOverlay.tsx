import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { api } from "../lib/tauri";

type DragMode = "draw" | "move" | "resize" | null;

export function RegionSelectorOverlay() {
  const params = new URLSearchParams(
    window.location.hash.split("?")[1] || ""
  );
  const purpose = params.get("purpose") || "recording";

  const [rect, setRect] = useState({
    x: 180,
    y: 120,
    width: 1280,
    height: 720,
  });
  const [aspectLabel, setAspectLabel] = useState<string>("Custom");
  const [dragMode, setDragMode] = useState<DragMode>(null);
  const [origin, setOrigin] = useState({ mx: 0, my: 0, x: 0, y: 0, w: 0, h: 0 });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") api.cancelRegionSelection();
      if (e.key === "Enter") confirmSelection();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [rect, aspectLabel]);

  const applyAspect = (label: string, w: number, h: number) => {
    setAspectLabel(label);
    if (label === "16:9") return { w, h: Math.round((w * 9) / 16) };
    if (label === "9:16") return { w, h: Math.round((w * 16) / 9) };
    if (label === "1:1") return { w, h: w };
    if (label === "4:3") return { w, h: Math.round((w * 3) / 4) };
    return { w, h };
  };

  const handleMouseDownBg = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget) return;
    setDragMode("draw");
    setOrigin({
      mx: e.clientX,
      my: e.clientY,
      x: e.clientX,
      y: e.clientY,
      w: 0,
      h: 0,
    });
    setRect({ x: e.clientX, y: e.clientY, width: 10, height: 10 });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragMode) return;
    if (dragMode === "draw") {
      const x = Math.min(origin.mx, e.clientX);
      const y = Math.min(origin.my, e.clientY);
      const rawW = Math.max(32, Math.abs(e.clientX - origin.mx));
      const rawH = Math.max(32, Math.abs(e.clientY - origin.my));
      const { w, h } = applyAspect(aspectLabel, rawW, rawH);
      setRect({ x, y, width: w, height: h });
    } else if (dragMode === "move") {
      const dx = e.clientX - origin.mx;
      const dy = e.clientY - origin.my;
      setRect((r) => ({
        ...r,
        x: Math.max(0, origin.x + dx),
        y: Math.max(0, origin.y + dy),
      }));
    } else if (dragMode === "resize") {
      const rawW = Math.max(48, origin.w + (e.clientX - origin.mx));
      const rawH = Math.max(48, origin.h + (e.clientY - origin.my));
      const { w, h } = applyAspect(aspectLabel, rawW, rawH);
      setRect((r) => ({ ...r, width: w, height: h }));
    }
  };

  const handleMouseUp = () => setDragMode(null);

  const confirmSelection = async () => {
    const evenW = Math.max(32, rect.width - (rect.width % 2));
    const evenH = Math.max(32, rect.height - (rect.height % 2));
    await api.submitRegionSelection(
      {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: evenW,
        height: evenH,
        aspect_ratio: aspectLabel,
      },
      purpose
    );
  };

  return (
    <div
      onMouseDown={handleMouseDownBg}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      className="w-screen h-screen bg-black/45 relative cursor-crosshair select-none overflow-hidden"
    >
      {/* Top Toolbar */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        className="absolute top-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-4 py-2 rounded-2xl bg-[#11151e]/95 border border-slate-700 shadow-2xl text-xs"
      >
        <span className="text-slate-300 font-medium mr-1">
          Draw, drag, or resize region
        </span>
        {["16:9", "9:16", "1:1", "4:3", "Custom"].map((lbl) => (
          <button
            key={lbl}
            onClick={() => {
              const { w, h } = applyAspect(lbl, rect.width, rect.height);
              setRect((r) => ({ ...r, width: w, height: h }));
            }}
            className={`px-2.5 py-1 rounded-lg border ${
              aspectLabel === lbl
                ? "bg-cyan-500/20 border-cyan-400 text-cyan-300"
                : "bg-slate-800 border-slate-700 text-slate-300"
            }`}
          >
            {lbl}
          </button>
        ))}
        <span className="font-mono text-cyan-300 px-2">
          {Math.round(rect.width)}×{Math.round(rect.height)}
        </span>
        <button
          onClick={confirmSelection}
          className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-cyan-500 text-slate-950 font-semibold"
        >
          <Check className="w-3.5 h-3.5" />
          Confirm
        </button>
        <button
          onClick={() => api.cancelRegionSelection()}
          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800 text-slate-300"
        >
          <X className="w-3.5 h-3.5" />
          Esc
        </button>
      </div>

      {/* Selection Rectangle */}
      <div
        onMouseDown={(e) => {
          e.stopPropagation();
          setDragMode("move");
          setOrigin({
            mx: e.clientX,
            my: e.clientY,
            x: rect.x,
            y: rect.y,
            w: rect.width,
            h: rect.height,
          });
        }}
        style={{
          left: rect.x,
          top: rect.y,
          width: rect.width,
          height: rect.height,
        }}
        className="absolute border-2 border-cyan-400 bg-cyan-400/10 cursor-move shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
      >
        <div className="absolute -top-6 left-0 px-2 py-0.5 rounded bg-cyan-500 text-slate-950 text-[11px] font-mono font-bold">
          {Math.round(rect.width)}×{Math.round(rect.height)} @ ({Math.round(rect.x)},{" "}
          {Math.round(rect.y)})
        </div>
        {/* Bottom-right resize handle */}
        <div
          onMouseDown={(e) => {
            e.stopPropagation();
            setDragMode("resize");
            setOrigin({
              mx: e.clientX,
              my: e.clientY,
              x: rect.x,
              y: rect.y,
              w: rect.width,
              h: rect.height,
            });
          }}
          className="w-4 h-4 bg-cyan-400 border-2 border-slate-950 rounded-sm absolute -bottom-2 -right-2 cursor-nwse-resize"
        />
      </div>
    </div>
  );
}

