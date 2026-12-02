import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Phone, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export function MobileVerification() {
  const qc = useQueryClient();
  const [mobile, setMobile] = useState("");
  const [msg, setMsg] = useState("");
  const status = useQuery({
    queryKey: ["verify-mobile"],
    queryFn: () => apiFetch<{ mobile?: string | null; verified?: boolean }>("/auth/verify-mobile"),
  });

  const save = useMutation({
    mutationFn: () =>
      apiFetch("/auth/verify-mobile", {
        method: "POST",
        body: JSON.stringify({ mobile }),
      }),
    onSuccess: () => {
      setMsg("Mobile linked.");
      void qc.invalidateQueries({ queryKey: ["verify-mobile"] });
    },
    onError: (e: any) => setMsg(e?.message || "Could not verify mobile."),
  });

  const remove = useMutation({
    mutationFn: () => apiFetch("/auth/verify-mobile", { method: "DELETE" }),
    onSuccess: () => {
      setMsg("Mobile unlinked.");
      void qc.invalidateQueries({ queryKey: ["verify-mobile"] });
    },
  });

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-sm text-foreground">
          <Phone size={15} className="text-primary" /> Verified Mobile Number
        </div>
        {status.data?.verified && (
          <span className="inline-flex items-center gap-1 text-emerald-600 font-semibold">
            <CheckCircle2 size={13} /> Verified
          </span>
        )}
      </div>
      {status.data?.mobile ? (
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono font-semibold text-foreground">{status.data.mobile}</span>
          <button
            type="button"
            onClick={() => remove.mutate()}
            disabled={remove.isPending}
            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-destructive hover:bg-destructive/10"
          >
            <Trash2 size={12} /> Remove
          </button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <input
            type="tel"
            value={mobile}
            onChange={(e) => setMobile(e.target.value)}
            placeholder="+92 300 0000000"
            className="flex-1 rounded-lg border border-input bg-background px-3 py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={!mobile.trim() || save.isPending}
            onClick={() => save.mutate()}
            className="rounded-lg bg-primary px-3 py-1.5 font-semibold text-primary-foreground disabled:opacity-50"
          >
            Link Mobile
          </button>
        </div>
      )}
      {msg && <div className="text-muted-foreground">{msg}</div>}
    </div>
  );
}
