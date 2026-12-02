import { Mic, MicOff, PhoneOff } from "lucide-react";

export function CallOverlay({ engine }: { engine: any }) {
  const st = engine?.state;
  if (!st || st.status === "idle") return null;

  const mins = String(Math.floor(st.durationSec / 60)).padStart(2, "0");
  const secs = String(st.durationSec % 60).padStart(2, "0");

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-4 rounded-2xl border border-emerald-500/40 bg-slate-900 text-white px-5 py-3 shadow-2xl">
      <div>
        <div className="text-xs font-bold">{st.peer?.name || "NOC Voice Call"}</div>
        <div className="text-[11px] text-emerald-400 font-mono">
          {st.status === "calling" ? "Calling…" : `${mins}:${secs}`}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => engine.toggleMute()}
          className="p-2 rounded-full bg-white/10 hover:bg-white/20"
          aria-label={st.muted ? "Unmute" : "Mute"}
        >
          {st.muted ? <MicOff size={15} /> : <Mic size={15} />}
        </button>
        <button
          type="button"
          onClick={() => engine.end()}
          className="p-2 rounded-full bg-rose-600 hover:bg-rose-500"
          aria-label="Hang up"
        >
          <PhoneOff size={15} />
        </button>
      </div>
    </div>
  );
}
