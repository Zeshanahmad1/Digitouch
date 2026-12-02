// @ts-nocheck
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Edit3, Loader2, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

export const KINDS = [
  { id: "msisdn", label: "Phone number (MSISDN)", placeholder: "+14155552671" },
  { id: "callerid", label: "Caller ID / Pool number", placeholder: "+442079460000" },
  { id: "sender", label: "Sender ID / Alpha tag", placeholder: "Discord" },
  { id: "chat", label: "Telegram chat ID", placeholder: "@username or numeric ID" },
  { id: "environment", label: "Voice / SIP environment", placeholder: "lab-sip-eu-1" },
  { id: "endpoint", label: "IP / Webhook endpoint", placeholder: "https://probe.example.com/health" },
  { id: "sim", label: "SIM / Node identity", placeholder: "SIM-PK-01" },
];

const PAGE = "AssuranceScope";

export default function AssuranceScope() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["assurance-assets"],
    queryFn: () => apiFetch<{ assets: any[]; canEdit: boolean }>("/assurance/assets"),
  });

  const [kind, setKind] = useState("msisdn");
  const [value, setValue] = useState("");
  const [label, setLabel] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [attested, setAttested] = useState(false);
  const [bulkReport, setBulkReport] = useState<any>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "revoked">("all");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [selected, setSelected] = useState<number[]>([]);
  const [editing, setEditing] = useState<any>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editExpiry, setEditExpiry] = useState("");

  const refresh = () => qc.invalidateQueries({ queryKey: ["assurance-assets"] });

  const add = useMutation({
    mutationFn: () =>
      apiFetch("/assurance/assets", {
        method: "POST",
        body: JSON.stringify({ kind, value, label, expiresAt: expiresAt || undefined }),
      }),
    onSuccess: () => {
      setValue("");
      setLabel("");
      setExpiresAt("");
      setMsg({ ok: true, text: "Approved item saved to test scope." });
      refresh();
    },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  });

  const bulkAdd = useMutation({
    mutationFn: () =>
      apiFetch<any>("/assurance/assets/bulk", {
        method: "POST",
        body: JSON.stringify({ kind, values: bulkText, label, expiresAt: expiresAt || undefined, attested }),
      }),
    onSuccess: (res) => {
      setBulkText("");
      setAttested(false);
      setBulkReport(res);
      setMsg({ ok: true, text: `Imported ${res?.added ?? 0} item(s). ${res?.already ?? 0} already present.` });
      refresh();
    },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  });

  const revoke = useMutation({
    mutationFn: (id: number) => apiFetch(`/assurance/assets/${id}/revoke`, { method: "POST", body: "{}" }),
    onSuccess: () => {
      setMsg({ ok: true, text: "Scope item withdrawn." });
      refresh();
    },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  });

  const bulkWithdraw = useMutation({
    mutationFn: () =>
      apiFetch<{ withdrawn: number }>("/assurance/assets/withdraw", {
        method: "POST",
        body: JSON.stringify({ ids: selected }),
      }),
    onSuccess: (r) => {
      setSelected([]);
      setMsg({ ok: true, text: `Withdrew ${r.withdrawn} item(s).` });
      refresh();
    },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  });

  const remove = useMutation({
    mutationFn: (id: number) => apiFetch(`/assurance/assets/${id}/remove`, { method: "POST", body: "{}" }),
    onSuccess: () => {
      setMsg({ ok: true, text: "Withdrawn entry hidden from list (history preserved in audit)." });
      refresh();
    },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  });

  const editSave = useMutation({
    mutationFn: () =>
      apiFetch(`/assurance/assets/${editing.id}/edit`, {
        method: "POST",
        body: JSON.stringify({ label: editLabel, expiresAt: editExpiry || undefined }),
      }),
    onSuccess: () => {
      setEditing(null);
      setMsg({ ok: true, text: "Updated item metadata and expiry." });
      refresh();
    },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  });

  const assets = Array.isArray(q.data?.assets) ? q.data.assets : [];
  const canEdit = Boolean(q.data?.canEdit);

  const filtered = useMemo(() => {
    return assets.filter((a) => {
      if (statusFilter === "active" && a.revoked) return false;
      if (statusFilter === "revoked" && !a.revoked) return false;
      if (kindFilter !== "all" && a.kind !== kindFilter) return false;
      return true;
    });
  }, [assets, statusFilter, kindFilter]);

  if (q.isLoading) {
    return (
      <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground">
        <Loader2 className="animate-spin" size={16} /> Loading approved scope registry...
      </div>
    );
  }

  const activeKindMeta = KINDS.find((k) => k.id === kind) ?? KINDS[0];

  return (
    <div className="space-y-5" data-page={PAGE}>
      {msg && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-medium ${
            msg.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          }`}
        >
          <span>{msg.text}</span>
          <button type="button" onClick={() => setMsg(null)} className="opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      )}

      {canEdit ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-xl border border-border bg-card p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <ShieldCheck size={16} className="text-primary" /> Approve Single Target or Pool Item
            </h3>
            <p className="text-muted-foreground">
              Formal campaigns can only target approved items, verified Caller IDs, and registered Sender tags listed below.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="font-medium text-muted-foreground">Asset Kind</span>
                <select className="tk-input w-full" value={kind} onChange={(e) => setKind(e.target.value)}>
                  {KINDS.map((k) => (
                    <option key={k.id} value={k.id}>{k.label}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-muted-foreground">Value</span>
                <input
                  className="tk-input w-full font-mono"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={activeKindMeta.placeholder}
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-muted-foreground">Label / Authorization Ref</span>
                <input
                  className="tk-input w-full"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="e.g. QA Carrier Pool A"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-muted-foreground">Optional Expiry Date</span>
                <input
                  type="date"
                  className="tk-input w-full"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </label>
            </div>
            <button
              type="button"
              className="tk-btn tk-btn-primary"
              disabled={!value.trim() || add.isPending}
              onClick={() => add.mutate()}
            >
              {add.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Approve Item
            </button>
          </div>

          <div className="rounded-xl border border-border bg-card p-5 space-y-3 text-xs">
            <h3 className="text-sm font-semibold">Bulk Import with Attestation</h3>
            <p className="text-muted-foreground">
              Paste multiple values separated by newlines, commas, or semicolons (up to 500 per batch) for kind:{" "}
              <strong className="text-foreground">{activeKindMeta.label}</strong>.
            </p>
            <textarea
              className="tk-input w-full font-mono"
              rows={3}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`e.g.\n+14155552671\n+447700900123`}
            />
            <label className="flex items-start gap-2 text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={attested}
                onChange={(e) => setAttested(e.target.checked)}
              />
              <span>I attest these targets belong to the company or their holders explicitly consented to active testing.</span>
            </label>
            {bulkReport && (
              <div className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11px] tabular-nums">
                Added: <strong>{bulkReport.added}</strong> · Already active: <strong>{bulkReport.already}</strong> · Rejected: <strong>{bulkReport.invalid?.length ?? 0}</strong>
              </div>
            )}
            <button
              type="button"
              className="tk-btn"
              disabled={!bulkText.trim() || !attested || bulkAdd.isPending}
              onClick={() => bulkAdd.mutate()}
            >
              {bulkAdd.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              Import Bulk Scope
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
          Viewing approved test scope in read-only mode. Managers or Cloud Administrators approve and withdraw entries.
        </div>
      )}

      <div className="rounded-xl border border-border bg-card p-5 text-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h4 className="text-sm font-semibold">Approved Scope Registry ({filtered.length})</h4>
            <p className="text-muted-foreground">Active targets and authorized Caller / Sender ID pools.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className="tk-input h-8 text-xs" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
              <option value="all">All kinds</option>
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>{k.label}</option>
              ))}
            </select>
            <select className="tk-input h-8 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)}>
              <option value="all">All statuses</option>
              <option value="active">Active only</option>
              <option value="revoked">Withdrawn only</option>
            </select>
            {canEdit && selected.length > 0 && (
              <button
                type="button"
                className="tk-btn text-destructive border-destructive/30"
                disabled={bulkWithdraw.isPending}
                onClick={() => bulkWithdraw.mutate()}
              >
                Withdraw Selected ({selected.length})
              </button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground">No matching test scope items found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="tk-table w-full text-left">
              <thead>
                <tr>
                  {canEdit && <th className="w-8" />}
                  <th>Kind</th>
                  <th>Value</th>
                  <th>Label</th>
                  <th>Expiry</th>
                  <th>Status</th>
                  <th>Approved By</th>
                  {canEdit && <th className="text-right">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {filtered.map((a: any) => {
                  const expired = Boolean(a.expiresAt && new Date(a.expiresAt).getTime() <= Date.now());
                  const isActive = !a.revoked && !expired;
                  return (
                    <tr key={a.id}>
                      {canEdit && (
                        <td>
                          {!a.revoked && (
                            <input
                              type="checkbox"
                              checked={selected.includes(a.id)}
                              onChange={(e) =>
                                setSelected((prev) =>
                                  e.target.checked ? [...prev, a.id] : prev.filter((id) => id !== a.id),
                                )
                              }
                            />
                          )}
                        </td>
                      )}
                      <td className="font-medium uppercase text-[11px] text-muted-foreground">{a.kind}</td>
                      <td className="font-mono font-semibold">{a.value}</td>
                      <td>{a.label || "—"}</td>
                      <td className="tabular-nums text-muted-foreground">
                        {a.expiresAt ? new Date(a.expiresAt).toLocaleDateString() : "No expiry"}
                      </td>
                      <td>
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                            isActive
                              ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                              : "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          }`}
                        >
                          {a.revoked ? "Withdrawn" : expired ? "Expired" : "Active"}
                        </span>
                      </td>
                      <td className="text-muted-foreground">{a.approvedBy || "—"}</td>
                      {canEdit && (
                        <td className="text-right space-x-1.5 whitespace-nowrap">
                          {!a.revoked ? (
                            <>
                              <button
                                type="button"
                                className="tk-btn h-7 px-2"
                                onClick={() => {
                                  setEditing(a);
                                  setEditLabel(a.label || "");
                                  setEditExpiry(a.expiresAt ? a.expiresAt.slice(0, 10) : "");
                                }}
                              >
                                <Edit3 size={12} /> Edit
                              </button>
                              <button
                                type="button"
                                className="tk-btn h-7 px-2 text-destructive"
                                onClick={() => revoke.mutate(a.id)}
                              >
                                Withdraw
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="tk-btn h-7 px-2 text-muted-foreground"
                              onClick={() => remove.mutate(a.id)}
                            >
                              <Trash2 size={12} /> Remove
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 space-y-4 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold">Edit Approved Item</h4>
              <button type="button" onClick={() => setEditing(null)}><X size={16} /></button>
            </div>
            <p className="font-mono text-muted-foreground">{editing.kind.toUpperCase()}: {editing.value}</p>
            <label className="block space-y-1">
              <span className="font-medium">Label / Reference</span>
              <input className="tk-input w-full" value={editLabel} onChange={(e) => setEditLabel(e.target.value)} />
            </label>
            <label className="block space-y-1">
              <span className="font-medium">Expiry Date (optional)</span>
              <input type="date" className="tk-input w-full" value={editExpiry} onChange={(e) => setEditExpiry(e.target.value)} />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" className="tk-btn" onClick={() => setEditing(null)}>Cancel</button>
              <button type="button" className="tk-btn tk-btn-primary" disabled={editSave.isPending} onClick={() => editSave.mutate()}>
                {editSave.isPending ? <Loader2 size={14} className="animate-spin" /> : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
