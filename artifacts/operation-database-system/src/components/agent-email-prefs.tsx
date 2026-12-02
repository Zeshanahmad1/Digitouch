import { useState } from "react";
import { Mail } from "lucide-react";

export function AgentEmailPrefs() {
  const [autoCc, setAutoCc] = useState(false);
  const [signature, setSignature] = useState(() => localStorage.getItem("agent-email-sig") || "");
  const [saved, setSaved] = useState(false);

  return (
    <div className="mt-4 rounded-xl border border-border bg-card p-4 space-y-3 text-xs">
      <div className="flex items-center gap-2 font-bold text-sm text-foreground">
        <Mail size={15} className="text-primary" /> Agent Email Preferences
      </div>
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={autoCc} onChange={(e) => setAutoCc(e.target.checked)} />
        <span>Auto-CC my personal mailbox on outgoing ticket replies</span>
      </label>
      <div>
        <label className="block text-muted-foreground mb-1">Personal reply signature</label>
        <textarea
          rows={2}
          value={signature}
          onChange={(e) => setSignature(e.target.value)}
          placeholder="Best regards, NOC Support Specialist"
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs"
        />
      </div>
      <button
        type="button"
        onClick={() => {
          localStorage.setItem("agent-email-sig", signature);
          setSaved(true);
          window.setTimeout(() => setSaved(false), 2000);
        }}
        className="rounded-lg bg-primary px-3 py-1.5 font-semibold text-primary-foreground"
      >
        {saved ? "Saved" : "Save agent preferences"}
      </button>
    </div>
  );
}
