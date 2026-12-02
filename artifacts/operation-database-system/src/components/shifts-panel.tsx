import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calendar, Check, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

type ShiftItem = {
  id: number;
  date: string;
  start: string;
  end: string;
  startsAt: string;
  endsAt: string;
  levelKey: string | null;
  teamId: number | null;
  memberIds: number[];
  memberNames: string[];
  duty: string;
  supervisorId: number | null;
  supervisorName: string;
  managerId: number | null;
  managerName: string;
  status: string;
  notes: string;
  recurrence: string;
  recurUntil: string;
  baseDate: string;
};

type NocMeta = {
  levels: Array<{ key: string; name: string }>;
  teams: Array<{ id: number; name: string }>;
  agents: Array<{ id: number; name: string; active: boolean }>;
};

const isoDate = (offsetDays = 0) => {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return d.toISOString().slice(0, 10);
};

const blankForm = () => ({
  id: null as number | null,
  date: isoDate(0),
  start: "08:00",
  end: "16:00",
  memberIds: [] as number[],
  levelKey: "",
  teamId: "",
  duty: "",
  supervisorId: "",
  managerId: "",
  notes: "",
  recurrence: "none",
  recurUntil: "",
  status: "scheduled",
});

export default function ShiftsPanel() {
  const qc = useQueryClient();
  const [from, setFrom] = useState(() => isoDate(-1));
  const [to, setTo] = useState(() => isoDate(14));
  const [form, setForm] = useState(blankForm);
  const [err, setErr] = useState("");

  const meta = useQuery({
    queryKey: ["noc-meta"],
    queryFn: () => apiFetch<NocMeta>("/noc/meta"),
    retry: false,
  });

  const shifts = useQuery({
    queryKey: ["noc-shifts", from, to],
    queryFn: () =>
      apiFetch<{ canManage: boolean; shifts: ShiftItem[] }>(
        `/shifts?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
    refetchInterval: poll(20000),
  });

  const reset = () => {
    setForm(blankForm());
    setErr("");
    void qc.invalidateQueries({ queryKey: ["noc-shifts"] });
  };

  const save = useMutation({
    mutationFn: () => {
      const payload = {
        date: form.date,
        start: form.start,
        end: form.end,
        memberIds: form.memberIds,
        levelKey: form.levelKey,
        teamId: Number(form.teamId) || null,
        duty: form.duty,
        supervisorId: Number(form.supervisorId) || null,
        managerId: Number(form.managerId) || null,
        notes: form.notes,
        recurrence: form.recurrence,
        recurUntil: form.recurrence === "none" ? "" : form.recurUntil,
        status: form.status,
      };
      return apiFetch(form.id ? `/shifts/${form.id}` : "/shifts", {
        method: form.id ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: reset,
    onError: (e) => setErr(e instanceof Error ? e.message : "Could not save shift."),
  });

  const remove = useMutation({
    mutationFn: (id: number) => apiFetch(`/shifts/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["noc-shifts"] }),
    onError: (e) => setErr(e instanceof Error ? e.message : "Could not delete shift."),
  });

  const toggleMember = (id: number) =>
    setForm((f) => ({
      ...f,
      memberIds: f.memberIds.includes(id)
        ? f.memberIds.filter((x) => x !== id)
        : [...f.memberIds, id],
    }));

  const canManage = Boolean(shifts.data?.canManage);
  const agents = (meta.data?.agents ?? []).filter((a) => a.active);
  const levels = meta.data?.levels ?? [];
  const teams = meta.data?.teams ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-xs">
        <div className="flex items-center gap-2">
          <Calendar size={16} className="text-primary" />
          <div>
            <h3 className="text-sm font-extrabold">NOC shift roster</h3>
            <p className="text-[11px] text-muted-foreground">
              Scheduled shifts control on-duty availability and ticket routing eligibility.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 font-semibold">
            From
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
            />
          </label>
          <label className="flex items-center gap-1.5 font-semibold">
            To
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs"
            />
          </label>
        </div>
      </div>

      {canManage && (
        <section className="rounded-xl border border-border bg-card p-4 text-xs">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-sm font-extrabold">
              {form.id ? `Edit shift #${form.id}` : "Schedule a new shift"}
            </h4>
            {form.id && (
              <button
                type="button"
                onClick={reset}
                className="inline-flex items-center gap-1 rounded border border-border px-2.5 py-1 text-[11px] font-bold hover:bg-muted"
              >
                <X size={12} /> Cancel edit
              </button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Date</span>
              <input
                type="date"
                value={form.date}
                onChange={(e) => setForm({ ...form, date: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Start</span>
              <input
                type="time"
                value={form.start}
                onChange={(e) => setForm({ ...form, start: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">End</span>
              <input
                type="time"
                value={form.end}
                onChange={(e) => setForm({ ...form, end: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">NOC Level</span>
              <select
                value={form.levelKey}
                onChange={(e) => setForm({ ...form, levelKey: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
              >
                <option value="">Any level</option>
                {levels.map((l) => (
                  <option key={l.key} value={l.key}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Team</span>
              <select
                value={form.teamId}
                onChange={(e) => setForm({ ...form, teamId: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
              >
                <option value="">None</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Recurrence</span>
              <select
                value={form.recurrence}
                onChange={(e) => setForm({ ...form, recurrence: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
              >
                <option value="none">One-time</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Duty / title</span>
              <input
                value={form.duty}
                onChange={(e) => setForm({ ...form, duty: e.target.value })}
                placeholder="e.g. Primary L1 Monitoring"
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] font-bold uppercase text-muted-foreground">Supervisor</span>
              <select
                value={form.supervisorId}
                onChange={(e) => setForm({ ...form, supervisorId: e.target.value })}
                className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
              >
                <option value="">None</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            {form.recurrence !== "none" ? (
              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Repeat until</span>
                <input
                  type="date"
                  value={form.recurUntil}
                  onChange={(e) => setForm({ ...form, recurUntil: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
                />
              </label>
            ) : (
              <label className="space-y-1">
                <span className="text-[10px] font-bold uppercase text-muted-foreground">Status</span>
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
                >
                  <option value="scheduled">Scheduled</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </label>
            )}
          </div>

          <div className="mt-3 space-y-1.5">
            <span className="text-[10px] font-bold uppercase text-muted-foreground">Assigned staff</span>
            <div className="flex flex-wrap gap-1.5">
              {agents.map((a) => {
                const on = form.memberIds.includes(a.id);
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => toggleMember(a.id)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                      on
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-background hover:bg-muted"
                    }`}
                  >
                    {a.name}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="mt-3 block space-y-1">
            <span className="text-[10px] font-bold uppercase text-muted-foreground">Notes</span>
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Handover instructions or coverage notes…"
              className="w-full rounded-lg border border-input bg-background px-2.5 py-2"
            />
          </label>

          {err && <p className="mt-2 font-bold text-destructive">{err}</p>}

          <div className="mt-3 flex justify-end">
            <button
              type="button"
              disabled={!form.memberIds.length || save.isPending}
              onClick={() => save.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground hover:opacity-90 disabled:opacity-40"
            >
              {save.isPending ? (
                <Loader2 size={13} className="animate-spin" />
              ) : form.id ? (
                <Check size={13} />
              ) : (
                <Plus size={13} />
              )}
              {form.id ? "Save shift" : "Schedule shift"}
            </button>
          </div>
        </section>
      )}

      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/50 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5">Date & time</th>
              <th className="px-3 py-2.5">Assigned staff</th>
              <th className="px-3 py-2.5">Duty & level</th>
              <th className="px-3 py-2.5">Status</th>
              {canManage && <th className="px-3 py-2.5 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shifts.isLoading && (
              <tr>
                <td colSpan={canManage ? 5 : 4} className="px-4 py-8 text-center text-muted-foreground">
                  <Loader2 className="inline animate-spin" size={14} /> Loading shifts…
                </td>
              </tr>
            )}
            {!shifts.isLoading && !(shifts.data?.shifts ?? []).length && (
              <tr>
                <td colSpan={canManage ? 5 : 4} className="px-4 py-8 text-center text-muted-foreground">
                  No shifts scheduled in this date range.
                </td>
              </tr>
            )}
            {(shifts.data?.shifts ?? []).map((s, idx) => (
              <tr key={`${s.id}-${s.date}-${idx}`}>
                <td className="px-4 py-3 font-semibold">
                  <p>{s.date}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {s.start} – {s.end}
                    {s.recurrence !== "none" ? ` · ${s.recurrence}` : ""}
                  </p>
                </td>
                <td className="px-3 py-3">
                  <p className="font-bold">{s.memberNames.join(", ") || "—"}</p>
                  {s.supervisorName && (
                    <p className="text-[11px] text-muted-foreground">Supervisor: {s.supervisorName}</p>
                  )}
                </td>
                <td className="px-3 py-3">
                  <p className="font-semibold">{s.duty || "Standard duty"}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {s.levelKey || "Any level"}
                    {s.notes ? ` · ${s.notes}` : ""}
                  </p>
                </td>
                <td className="px-3 py-3 capitalize">{s.status}</td>
                {canManage && (
                  <td className="px-3 py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            id: s.id,
                            date: s.baseDate || s.date,
                            start: s.start,
                            end: s.end,
                            memberIds: s.memberIds,
                            levelKey: s.levelKey ?? "",
                            teamId: s.teamId ? String(s.teamId) : "",
                            duty: s.duty,
                            supervisorId: s.supervisorId ? String(s.supervisorId) : "",
                            managerId: s.managerId ? String(s.managerId) : "",
                            notes: s.notes,
                            recurrence: s.recurrence || "none",
                            recurUntil: s.recurUntil || "",
                            status: s.status || "scheduled",
                          })
                        }
                        className="rounded border border-border p-1.5 hover:bg-muted"
                        aria-label={`Edit shift ${s.id}`}
                      >
                        <Pencil size={12} />
                      </button>
                      <button
                        type="button"
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(s.id)}
                        className="rounded border border-destructive/30 p-1.5 text-destructive hover:bg-destructive/10"
                        aria-label={`Delete shift ${s.id}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
