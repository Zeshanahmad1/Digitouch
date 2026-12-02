// @ts-nocheck
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, ShieldCheck, Plus, Trash2, CheckCircle2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export const KINDS = [
  { id: "msisdn", label: "Phone number (MSISDN)" },
  { id: "chat", label: "Telegram chat ID" },
  { id: "environment", label: "Voice / SIP environment" },
  { id: "endpoint", label: "IP / Webhook endpoint" },
  { id: "callerid", label: "Caller ID / Number pool" },
  { id: "sender", label: "Sender ID / Alpha tag" },
  { id: "sim", label: "SIM / Node identity" },
];

export const PAGE = "AssuranceScope";

export default function AssuranceScope() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["assurance-assets"], queryFn: () => apiFetch<any[]>("/assurance/assets") });
  const [kind, setKind] = useState("msisdn");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [attested, setAttested] = useState(false);
  const [msg, setMsg] = useState("");

  const refresh = () => qc.invalidateQueries({ queryKey: ["assurance-assets"] });
  const add = useMutation({
    mutationFn: () => apiFetch("/assurance/assets", { method: "POST", body: JSON.stringify({ kind, value, note }) }),
    onSuccess: () => { setValue(""); setNote(""); setMsg("Added to approved test scope."); refresh(); },
    onError: (e: Error) => setMsg(e.message),
  });
  const bulkAdd = useMutation({
    mutationFn: () => apiFetch("/assurance/assets/bulk", { method: "POST", body: JSON.stringify({ kind, raw: bulkText, attested }) }),
    onSuccess: () => { setBulkText(""); setAttested(false); setMsg("Bulk items added successfully."); refresh(); },
    onError: (e: Error) => setMsg(e.message),
  });
  const revoke = useMutation({
    mutationFn: (id: number) => apiFetch(`/assurance/assets/${id}/revoke`, { method: "POST", body: "{}" }),
    onSuccess: () => { setMsg("Asset revoked."); refresh(); },
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiFetch(`/assurance/assets/${id}/remove`, { method: "POST", body: "{}" }),
    onSuccess: () => { setMsg("Withdrawn item removed."); refresh(); },
  });

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  const assets = q.data ?? [];

  return (
    <div className="space-y-6">
      <div className="tk-card tk-detail space-y-4 text-xs">
        <h3 className="text-sm font-semibold flex items-center gap-2">
          <ShieldCheck size={16} className="text-primary" /> Approved Test Scope &amp; Asset Vault
        </h3>
        <p className="tk-muted">
          Only items explicitly approved in this vault may be tested by Messaging Assurance campaigns. Testing anything else is blocked.
        </p>

        {msg && <p className="text-emerald-600 dark:text-emerald-400 font-medium">{msg}</p>}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <label className="block">
            Kind
            <select className="tk-input w-full mt-1" value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>{k.label}</option>
              ))}
            </select>
          </label>
          <label className="block md:col-span-2">
            Value (number, chat ID, endpoint URL, sender ID)
            <input className="tk-input w-full mt-1" value={value} onChange={(e) => setValue(e.target.value)} placeholder="e.g. +14155552671 or DigiTouchOTP" />
          </label>
        </div>
        <label className="block">
          Note / authorization ref
          <input className="tk-input w-full mt-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Approved for carrier testing in QA environment" />
        </label>
        <button
          type="button"
          className="tk-btn tk-btn-primary"
          disabled={!value.trim() || add.isPending}
          onClick={() => add.mutate()}
        >
          <Plus size={14} /> Approve item
        </button>
      </div>

      <div className="tk-card tk-detail space-y-3 text-xs">
        <h4 className="font-semibold">Bulk Import with Attestation</h4>
        <textarea
          className="tk-input w-full"
          rows={3}
          value={bulkText}
          onChange={(e) => setBulkText(e.target.value)}
          placeholder="Paste multiple items (one per line)..."
        />
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} />
          I attest that all pasted numbers and endpoints are authorized for active messaging test campaigns.
        </label>
        <button
          type="button"
          className="tk-btn"
          disabled={!bulkText.trim() || !attested || bulkAdd.isPending}
          onChange={() => {}}
          onClick={() => bulkAdd.mutate()}
        >
          Import bulk scope
        </button>
      </div>

      <div className="tk-card tk-detail overflow-x-auto text-xs">
        <h4 className="font-semibold mb-3">Approved Assets ({assets.length})</h4>
        {assets.length === 0 ? (
          <p className="tk-muted">No test scope items approved yet.</p>
        ) : (
          <table className="tk-table w-full text-left">
            <thead>
              <tr>
                <th>Kind</th>
                <th>Value</th>
                <th>Note</th>
                <th>Status</th>
                <th>Approved By</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {assets.map((a: any) => (
                <tr key={a.id}>
                  <td className="capitalize font-medium">{a.kind}</td>
                  <td className="font-mono">{a.value}</td>
                  <td className="text-muted-foreground">{a.note || "—"}</td>
                  <td>
                    <span className={`px-2 py-0.5 rounded-full font-semibold ${a.status === "active" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300"}`}>
                      {a.status}
                    </span>
                  </td>
                  <td>{a.approvedBy}</td>
                  <td className="text-right">
                    {a.status === "active" ? (
                      <button type="button" className="tk-btn text-destructive" onClick={() => revoke.mutate(a.id)}>Revoke</button>
                    ) : (
                      <button type="button" className="tk-btn" onClick={() => remove.mutate(a.id)}>Remove</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
