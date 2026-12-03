import { useAppStore } from "../store/useAppStore";

export function AudioMeterBar({ muted = false }: { muted?: boolean }) {
  const { audioLevel } = useAppStore();
  const pct = muted ? 0 : Math.round(audioLevel.normalized * 100);

  return (
    <div className="space-y-1">
      <div className="h-2.5 w-full rounded-full bg-slate-900 border border-slate-800 overflow-hidden p-0.5">
        <div
          className={`h-full rounded-full transition-all duration-75 ${
            audioLevel.clipping
              ? "bg-rose-500"
              : pct > 75
                ? "bg-amber-400"
                : "bg-gradient-to-r from-cyan-500 to-emerald-400"
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex justify-between text-[11px] font-mono text-slate-400">
        <span>{muted ? "MUTED" : `RMS ${audioLevel.rms_db.toFixed(1)} dBFS`}</span>
        <span>Peak {audioLevel.peak_db.toFixed(1)} dB</span>
      </div>
    </div>
  );
}

