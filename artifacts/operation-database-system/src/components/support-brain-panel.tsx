import { useState } from "react";
import { Sparkles, Check, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export function SupportBrainPanel({
  ticketId,
  onUse,
  onReject,
}: {
  ticketId: number;
  onUse: (text: string) => void;
  onReject?: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const generate = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await apiFetch<{ reply: string }>("/assistant/ask", {
        method: "POST",
        body: JSON.stringify({ message: `draft reply #${ticketId}` }),
      });
      setDraft(res?.reply || "");
    } catch (e: any) {
      setError(e?.message || "Could not draft reply.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2 text-xs">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 font-bold text-primary">
          <Sparkles size={13} /> Support Brain Draft Assistant
        </span>
        <button
          type="button"
          onClick={generate}
          disabled={busy}
          className="rounded-lg bg-primary px-2.5 py-1 font-semibold text-primary-foreground disabled:opacity-50"
        >
          {busy ? "Drafting…" : draft ? "Regenerate" : "Suggest reply"}
        </button>
      </div>
      {error && <p className="text-destructive">{error}</p>}
      {draft && (
        <div className="space-y-2">
          <div className="rounded-lg border border-border bg-background p-2.5 whitespace-pre-wrap text-foreground">
            {draft}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onUse(draft)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white"
            >
              <Check size={12} /> Use draft
            </button>
            {onReject && (
              <button
                type="button"
                onClick={() => {
                  setDraft("");
                  onReject();
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 font-semibold"
              >
                <X size={12} /> Dismiss
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
