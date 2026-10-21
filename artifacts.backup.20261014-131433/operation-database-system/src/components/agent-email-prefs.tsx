// @ts-nocheck -- loosely typed API payloads
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Mail, Plus, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

const input = "w-full rounded-lg border border-input bg-background px-3 py-2 text-xs outline-none focus:border-primary";
const toggleRows = [
  ["notifyOnCreate", "Ticket created"],
  ["notifyOnAssign", "Ticket assigned to me / my shift"],
  ["notifyOnEscalate", "Priority escalated"],
  ["notifyOnResolve", "Ticket resolved"],
];

/** Every team member (NOC agents included) manages their own email alerts, auto-reply and email-to-ticket rules here. */
export function AgentEmailPrefs() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["email-prefs"], queryFn: () => apiFetch<any>("/support/email-prefs") });
  const [form, setForm] = useState<any>(null);
  useEffect(() => { if (q.data && !form) setForm(q.data); }, [q.data]);
  const save = useMutation({
    mutationFn: () => apiFetch<any>("/support/email-prefs", { method: "PUT", body: JSON.stringify(form) }),
    onSuccess: (saved) => { setForm(saved); void qc.invalidateQueries({ queryKey: ["email-prefs"] }); },
  });
  const set = (patch: any) => setForm((f: any) => ({ ...f, ...patch }));
  const dirty = form && q.data && JSON.stringify(form) !== JSON.stringify(q.data);

  return (
    <section className="rounded-lg border border-border bg-card p-5" aria-label="My email preferences">
      <div className="mb-4 flex items-center gap-2">
        <Mail size={16} className="text-primary" />
        <h3 className="text-sm font-extrabold">My email preferences</h3>
      </div>
      {q.isLoading || !form ? (
        <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 size={14} className="animate-spin" /> Loading…</p>
      ) : q.isError ? (
        <p role="alert" className="text-xs text-destructive">Could not load your preferences. <button type="button" className="underline" onClick={() => void q.refetch()}>Retry</button></p>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-3">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Email me when</p>
            {toggleRows.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-xs font-bold">
                <input type="checkbox" checked={Boolean(form[key])} onChange={(e) => set({ [key]: e.target.checked })} /> {label}
              </label>
            ))}
            <label className="flex items-center gap-2 text-xs font-bold">
              <input type="checkbox" checked={Boolean(form.replyUpdatesTicket)} onChange={(e) => set({ replyUpdatesTicket: e.target.checked })} />
              Replying to a ticket email updates the ticket
            </label>
            <label className="block text-xs font-bold">Digest
              <select className={`${input} mt-1`} value={form.digest} onChange={(e) => set({ digest: e.target.value })}>
                <option value="off">Off (instant emails)</option><option value="hourly">Hourly summary</option><option value="daily">Daily summary</option>
              </select>
            </label>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <label className="flex items-center gap-2"><input type="checkbox" checked={Boolean(form.quietHours?.enabled)} onChange={(e) => set({ quietHours: { ...form.quietHours, enabled: e.target.checked } })} /> Quiet hours</label>
              <input type="time" className={`${input} w-28`} value={form.quietHours?.start} onChange={(e) => set({ quietHours: { ...form.quietHours, start: e.target.value } })} aria-label="Quiet hours start" />
              <span>to</span>
              <input type="time" className={`${input} w-28`} value={form.quietHours?.end} onChange={(e) => set({ quietHours: { ...form.quietHours, end: e.target.value } })} aria-label="Quiet hours end" />
            </div>
          </div>
          <div className="space-y-3">
            <p className="text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Auto-reply</p>
            <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={Boolean(form.autoReply?.enabled)} onChange={(e) => set({ autoReply: { ...form.autoReply, enabled: e.target.checked } })} /> Send an automatic reply</label>
            <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={Boolean(form.autoReply?.onlyOutsideShift)} onChange={(e) => set({ autoReply: { ...form.autoReply, onlyOutsideShift: e.target.checked } })} /> Only outside my shift</label>
            <input className={input} placeholder="Subject" maxLength={150} value={form.autoReply?.subject ?? ""} onChange={(e) => set({ autoReply: { ...form.autoReply, subject: e.target.value } })} />
            <textarea className={`${input} min-h-20`} placeholder="Message" maxLength={2000} value={form.autoReply?.body ?? ""} onChange={(e) => set({ autoReply: { ...form.autoReply, body: e.target.value } })} />
            <p className="pt-2 text-[10px] font-bold uppercase tracking-[.16em] text-muted-foreground">Inbound email rules ({form.rules.length}/20)</p>
            {form.rules.map((r: any, i: number) => (
              <div key={r.id} className="grid grid-cols-[1fr_1fr_auto_auto] items-center gap-2">
                <input className={input} placeholder="From contains" value={r.from} onChange={(e) => set({ rules: form.rules.map((x: any, j: number) => (j === i ? { ...x, from: e.target.value } : x)) })} />
                <input className={input} placeholder="Subject contains" value={r.subjectContains} onChange={(e) => set({ rules: form.rules.map((x: any, j: number) => (j === i ? { ...x, subjectContains: e.target.value } : x)) })} />
                <select className={input} value={r.action} onChange={(e) => set({ rules: form.rules.map((x: any, j: number) => (j === i ? { ...x, action: e.target.value } : x)) })}>
                  <option value="create-ticket">Create ticket</option><option value="tag">Tag</option><option value="ignore">Ignore</option>
                </select>
                <button type="button" aria-label="Remove rule" className="rounded-md border border-border p-2 hover:bg-destructive/10" onClick={() => set({ rules: form.rules.filter((_: any, j: number) => j !== i) })}><Trash2 size={13} /></button>
              </div>
            ))}
            <button type="button" disabled={form.rules.length >= 20} className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-xs font-extrabold hover:bg-muted disabled:opacity-50" onClick={() => set({ rules: [...form.rules, { id: `rule-${Date.now()}`, from: "", subjectContains: "", action: "create-ticket", tag: "" }] })}><Plus size={13} /> Add rule</button>
          </div>
          <div className="flex items-center gap-3 lg:col-span-2">
            <button type="button" disabled={!dirty || save.isPending} onClick={() => save.mutate()} className="rounded-md bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground disabled:opacity-50">{save.isPending ? "Saving…" : "Save preferences"}</button>
            {save.isError && <span role="alert" className="text-xs font-bold text-destructive">{save.error.message}</span>}
            {save.isSuccess && !dirty && <span role="status" className="text-xs text-muted-foreground">Saved.</span>}
          </div>
        </div>
      )}
    </section>
  );
}
