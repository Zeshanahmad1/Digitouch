// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
/**
 * Performance Intelligence (CEO and Director Operations only).
 * Every figure comes from GET /performance/* (real tickets, tasks and customer ratings). Nothing here is hard-coded or estimated:
 * when there is not enough evidence the page says so instead of showing a number.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Info, Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

const BAND = {
  strong: { label: "Strong", color: "#16a34a" },
  on_track: { label: "On track", color: "#2563eb" },
  needs_support: { label: "Needs support", color: "#d97706" },
  insufficient_evidence: { label: "Not enough evidence", color: "#6b7280" },
  not_scored: { label: "Not scored", color: "#6b7280" },
};
const PALETTE = ["#2563eb", "#16a34a", "#d97706", "#9333ea"];
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "short", year: "2-digit", timeZone: "UTC" });
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString() : "—");
const dayOf = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString() : "—");
const ROLE = { member: "NOC agent", admin: "Operations Manager", super_admin: "Senior Operations Manager" };

function Pill({ band }: { band: string }) {
  const b = BAND[band] ?? BAND.not_scored;
  return <span style={{ display: "inline-block", padding: "1px 9px", borderRadius: 99, fontSize: 12, fontWeight: 700, color: "#fff", background: b.color }}>{b.label}</span>;
}
const Score = ({ v, big }: { v: number | null; big?: boolean }) =>
  v === null ? <span className="tk-muted" style={{ fontSize: big ? 14 : 12 }}>Not enough evidence</span> : <strong style={{ fontSize: big ? 30 : 15 }}>{v}</strong>;

/** Line chart that breaks at months with no evidence (a gap, never a zero). */
function Lines({ labels, series, min = 0, max = 100, height = 130 }: { labels: string[]; series: { name: string; color: string; values: (number | null)[] }[]; min?: number; max?: number; height?: number }) {
  const W = 560, padL = 30, padB = 18, padT = 6, H = height;
  const x = (i: number) => padL + (labels.length <= 1 ? 0 : (i * (W - padL - 6)) / (labels.length - 1));
  const y = (v: number) => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const any = series.some((s) => s.values.some((v) => v !== null));
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxWidth: 640, height: "auto" }} role="img" aria-label="Monthly trend">
        {[min, (min + max) / 2, max].map((g) => (
          <g key={g}><line x1={padL} x2={W - 4} y1={y(g)} y2={y(g)} stroke="currentColor" opacity={0.12} /><text x={2} y={y(g) + 4} fontSize={10} fill="currentColor" opacity={0.6}>{Math.round(g * 10) / 10}</text></g>
        ))}
        {labels.map((l, i) => (labels.length <= 6 || i % 2 === 0 || i === labels.length - 1) && <text key={l} x={x(i)} y={H - 4} fontSize={9} textAnchor="middle" fill="currentColor" opacity={0.6}>{monthLabel(l)}</text>)}
        {series.map((s) => {
          const segs: string[] = []; let cur = "";
          s.values.forEach((v, i) => { if (v === null) { if (cur) segs.push(cur); cur = ""; } else cur += `${cur ? "L" : "M"}${x(i)},${y(v)}`; });
          if (cur) segs.push(cur);
          return (
            <g key={s.name}>
              {segs.map((d, i) => <path key={i} d={d} fill="none" stroke={s.color} strokeWidth={2} />)}
              {s.values.map((v, i) => v !== null && <circle key={i} cx={x(i)} cy={y(v)} r={3} fill={s.color}><title>{`${s.name} · ${monthLabel(labels[i])}: ${v}`}</title></circle>)}
            </g>
          );
        })}
      </svg>
      {!any && <div className="tk-muted" style={{ fontSize: 12 }}>No monthly evidence yet for this measure.</div>}
      {series.length > 1 && <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 12 }}>{series.map((s) => <span key={s.name}><span style={{ color: s.color }}>●</span> {s.name}</span>)}</div>}
    </div>
  );
}
function Bars({ labels, values }: { labels: string[]; values: number[] }) {
  const W = 560, H = 110, padB = 18, top = Math.max(1, ...values);
  const bw = (W - 10) / labels.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", maxWidth: 640, height: "auto" }} role="img" aria-label="Tickets resolved per month">
      {values.map((v, i) => {
        const h = (v / top) * (H - padB - 14);
        return (
          <g key={labels[i]}>
            <rect x={5 + i * bw + 3} y={H - padB - h} width={bw - 6} height={h} rx={2} fill="#2563eb" opacity={0.85}><title>{`${monthLabel(labels[i])}: ${v}`}</title></rect>
            <text x={5 + i * bw + bw / 2} y={H - padB - h - 3} fontSize={9} textAnchor="middle" fill="currentColor">{v || ""}</text>
            {(labels.length <= 6 || i % 2 === 0 || i === labels.length - 1) && <text x={5 + i * bw + bw / 2} y={H - 4} fontSize={9} textAnchor="middle" fill="currentColor" opacity={0.6}>{monthLabel(labels[i])}</text>}
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------ employee detail ------------------------------ */
function ReviewForm({ employee, replacing, onDone, onCancel }: any) {
  const qc = useQueryClient();
  const now = new Date();
  const [f, setF] = useState({ period: replacing?.period ?? `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`, rating: replacing?.rating ?? 3, summary: "", strengths: "", improvements: "", reason: "" });
  const save = useMutation({
    mutationFn: () => apiFetch("/performance/reviews", { method: "POST", body: JSON.stringify({ employeeId: employee.id, ...f, rating: Number(f.rating), supersedes: replacing ? replacing.id : null }) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["perf-employee"] }); qc.invalidateQueries({ queryKey: ["perf-overview"] }); onDone(); },
  });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
      <strong>{replacing ? `Replace the review for ${replacing.period} (version ${replacing.version} stays in the history)` : `New review for ${employee.name}`}</strong>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <label>Month <input type="month" value={f.period} onChange={set("period")} disabled={!!replacing} /></label>
        <label>Rating <select value={f.rating} onChange={set("rating")}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} / 5</option>)}</select></label>
      </div>
      <label>Summary (explain the rating, at least 10 characters)<textarea rows={3} style={{ width: "100%" }} value={f.summary} onChange={set("summary")} maxLength={2000} /></label>
      <label>Strengths (optional)<textarea rows={2} style={{ width: "100%" }} value={f.strengths} onChange={set("strengths")} maxLength={1000} /></label>
      <label>Areas to improve (optional)<textarea rows={2} style={{ width: "100%" }} value={f.improvements} onChange={set("improvements")} maxLength={1000} /></label>
      {replacing && <label>Why this replaces the earlier review (required)<input style={{ width: "100%" }} value={f.reason} onChange={set("reason")} maxLength={500} /></label>}
      <div className="tk-muted" style={{ fontSize: 12 }}><Info size={12} style={{ verticalAlign: -1 }} /> The system saves the evidence it sees right now with this review. Reviews cannot be edited or deleted; they can only be replaced by a newer version.</div>
      {save.isError && <p className="tk-error" role="alert">{(save.error as Error)?.message || "The review could not be saved."}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save review"}</button>
        <button type="button" className="tk-btn" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

function Detail({ id, months, onBack }: { id: number; months: number; onBack: () => void }) {
  const [form, setForm] = useState<null | { replacing: any }>(null);
  const q = useQuery({ queryKey: ["perf-employee", id, months], queryFn: () => apiFetch<any>(`/performance/employees/${id}?months=${months}`), refetchInterval: poll(120000) });
  if (q.isLoading) return <Loader2 className="animate-spin" size={18} />;
  if (q.isError || !q.data) return <div><button type="button" className="tk-btn" onClick={onBack}><ArrowLeft size={14} /> Back</button><p className="tk-error" role="alert">This employee could not be loaded.</p></div>;
  const d = q.data, sc = d.scorecard, labels = d.months, m = d.monthly;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div><button type="button" className="tk-btn" onClick={onBack}><ArrowLeft size={14} /> All employees</button></div>
      <div className="tk-card tk-detail" style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
        <div><h2 style={{ margin: 0 }}>{d.person.name}</h2><div className="tk-muted">{ROLE[d.person.role] ?? d.person.role}{d.person.levelName ? ` · ${d.person.levelName}` : ""}{d.person.designation ? ` · ${d.person.designation}` : ""}{d.person.active ? "" : " · inactive"}</div></div>
        <div><div className="tk-muted" style={{ fontSize: 12 }}>Overall score (last {labels.length} months)</div><Score v={sc.score} big /></div>
        <Pill band={sc.band} />
        <div className="tk-muted" style={{ fontSize: 12 }}>Evidence coverage {sc.coverage}% of the role's KPI weight. {sc.score === null ? "A total needs at least 50%." : ""}<br />Open now: {sc.openAssigned}, overdue: {sc.openOverdue}. Resolved in window: {sc.resolved}.</div>
      </div>

      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
        {sc.kpis.map((k: any) => (
          <div key={k.key} className="tk-card tk-detail" style={{ borderTop: `4px solid ${k.score === null ? "#9ca3af" : k.score >= 85 ? "#16a34a" : k.score >= 70 ? "#2563eb" : "#d97706"}` }}>
            <div className="tk-muted" style={{ fontSize: 12 }}>{k.label} · weight {k.weight}</div>
            <div style={{ fontSize: 24, fontWeight: 800 }}>{k.score === null ? "—" : k.score}<span className="tk-muted" style={{ fontSize: 12, fontWeight: 400 }}> score</span></div>
            <div style={{ fontSize: 13 }}>{k.value === null ? "No value" : `${k.value}${k.unit}`} · {k.sample} record{k.sample === 1 ? "" : "s"} (needs {k.minSample})</div>
            <div className="tk-muted" style={{ fontSize: 12 }}>{k.note}</div>
            <details style={{ fontSize: 12 }}><summary style={{ cursor: "pointer" }}>How this is scored</summary>{k.how}</details>
          </div>
        ))}
        {sc.kpis.length === 0 && <div className="tk-card tk-detail tk-muted">This role is not scored automatically.</div>}
      </div>

      <div className="tk-card tk-detail" style={{ display: "grid", gap: 10 }}>
        <h3 style={{ margin: 0, fontSize: 15 }}>Monthly trend{d.directReports.length ? ` (team: ${d.directReports.map((p: any) => p.name).join(", ")})` : ""}</h3>
        <div className="tk-muted" style={{ fontSize: 12 }}>A gap means there was no evidence that month. It is never drawn as zero.</div>
        <div><strong style={{ fontSize: 13 }}>SLA compliance %</strong><Lines labels={labels} series={[{ name: "SLA %", color: "#2563eb", values: m.map((x: any) => x.slaPct) }]} /></div>
        <div><strong style={{ fontSize: 13 }}>Customer rating (1–5)</strong><Lines labels={labels} min={1} max={5} series={[{ name: "Rating", color: "#16a34a", values: m.map((x: any) => x.csatAvg) }]} /></div>
        <div><strong style={{ fontSize: 13 }}>Tickets resolved</strong><Bars labels={labels} values={m.map((x: any) => x.resolved)} /></div>
        <div className="tk-muted" style={{ fontSize: 12 }}>Tasks completed per month: {m.map((x: any) => `${monthLabel(x.month)} ${x.tasksDone}`).join(" · ")}</div>
      </div>

      <div style={{ display: "grid", gap: 10, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
        <div className="tk-card tk-detail">
          <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Recent resolved tickets (evidence)</h3>
          {d.evidence.resolvedTickets.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>No resolved tickets in this window.</p> : (
            <table className="tk-table"><thead><tr><th>Ticket</th><th>Resolved</th><th>SLA</th><th>Rating</th></tr></thead><tbody>
              {d.evidence.resolvedTickets.map((t: any) => <tr key={t.ref}><td>{t.ref}</td><td>{dayOf(t.resolvedAt)}</td><td>{t.onTime === null ? "no due time" : t.onTime ? "on time" : "late"}</td><td>{t.rating ?? "—"}</td></tr>)}
            </tbody></table>
          )}
        </div>
        <div className="tk-card tk-detail">
          <h3 style={{ margin: "0 0 6px", fontSize: 15 }}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> Open and past SLA now</h3>
          {d.evidence.overdueOpen.length === 0 ? <p className="tk-muted" style={{ margin: 0 }}>Nothing overdue.</p> : (
            <table className="tk-table"><thead><tr><th>Ticket</th><th>Was due</th><th>Late by</th></tr></thead><tbody>
              {d.evidence.overdueOpen.map((t: any) => <tr key={t.ref}><td>{t.ref}</td><td>{when(t.dueAt)}</td><td>{t.hoursLate} h</td></tr>)}
            </tbody></table>
          )}
        </div>
      </div>

      <div className="tk-card tk-detail" style={{ display: "grid", gap: 8 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Review history</h3>
          {!form && <button type="button" className="tk-btn tk-btn-primary" onClick={() => setForm({ replacing: null })}>Add review</button>}
        </div>
        {form && <ReviewForm employee={d.person} replacing={form.replacing} onDone={() => setForm(null)} onCancel={() => setForm(null)} />}
        {d.reviews.length === 0 && !form && <p className="tk-muted" style={{ margin: 0 }}>No reviews recorded yet.</p>}
        {d.reviews.map((r: any) => (
          <div key={r.id} style={{ borderTop: "1px solid rgba(128,128,128,.25)", paddingTop: 8, opacity: r.current ? 1 : 0.7 }}>
            <div><strong>{r.period}</strong> · rating <strong>{r.rating} / 5</strong> · version {r.version} {r.current ? <span style={{ color: "#16a34a", fontWeight: 700 }}>(current)</span> : <span className="tk-muted">(replaced)</span>}</div>
            <div className="tk-muted" style={{ fontSize: 12 }}>By {r.reviewerName} on {when(r.createdAt)}{r.snapshot ? ` · computed score at that time: ${r.snapshot.score === null ? "not enough evidence" : r.snapshot.score}` : ""}</div>
            <div style={{ whiteSpace: "pre-wrap" }}>{r.summary}</div>
            {r.strengths && <div style={{ fontSize: 13 }}><strong>Strengths:</strong> {r.strengths}</div>}
            {r.improvements && <div style={{ fontSize: 13 }}><strong>To improve:</strong> {r.improvements}</div>}
            {r.reason && <div className="tk-muted" style={{ fontSize: 12 }}>Reason for replacing the earlier version: {r.reason}</div>}
            {r.current && !form && <button type="button" className="tk-btn" style={{ marginTop: 4 }} onClick={() => setForm({ replacing: r })}>Replace…</button>}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------ compare ------------------------------ */
function Compare({ people, months, labels, onOpen }: any) {
  const [ids, setIds] = useState<number[]>([]);
  const chosen = ids.map((i) => people.find((p: any) => p.id === i)).filter(Boolean);
  const toggle = (id: number) => setIds((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= 4 ? cur : [...cur, id]));
  const keys = [...new Set(chosen.flatMap((p: any) => p.kpis.map((k: any) => k.key)))];
  const label = (k: string) => chosen.flatMap((p: any) => p.kpis).find((x: any) => x.key === k)?.label ?? k;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail">
        <strong>Pick up to 4 people</strong>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
          {people.map((p: any) => <label key={p.id} style={{ border: "1px solid rgba(128,128,128,.4)", borderRadius: 99, padding: "2px 10px", cursor: "pointer", background: ids.includes(p.id) ? "rgba(37,99,235,.15)" : "transparent" }}><input type="checkbox" checked={ids.includes(p.id)} onChange={() => toggle(p.id)} /> {p.name}</label>)}
        </div>
        <div className="tk-muted" style={{ fontSize: 12, marginTop: 6 }}><Info size={12} style={{ verticalAlign: -1 }} /> NOC agents are scored against their own level and managers against their team, so compare people in the same role for a fair reading.</div>
      </div>
      {chosen.length >= 2 && (
        <>
          <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
            <table className="tk-table"><thead><tr><th></th>{chosen.map((p: any, i: number) => <th key={p.id}><span style={{ color: PALETTE[i] }}>●</span> <a href="#" onClick={(e) => { e.preventDefault(); onOpen(p.id); }}>{p.name}</a></th>)}</tr></thead><tbody>
              <tr><td>Role / level</td>{chosen.map((p: any) => <td key={p.id}>{ROLE[p.role] ?? p.role}{p.levelName ? ` · ${p.levelName}` : ""}</td>)}</tr>
              <tr><td>Overall score</td>{chosen.map((p: any) => <td key={p.id}><Score v={p.score} /></td>)}</tr>
              <tr><td>Evidence coverage</td>{chosen.map((p: any) => <td key={p.id}>{p.coverage}%</td>)}</tr>
              {keys.map((k: string) => <tr key={k}><td>{label(k)}</td>{chosen.map((p: any) => { const x = p.kpis.find((y: any) => y.key === k); return <td key={p.id}>{x ? (x.score === null ? <span className="tk-muted">not enough evidence ({x.sample}/{x.minSample})</span> : `${x.score} (${x.value}${x.unit})`) : "—"}</td>; })}</tr>)}
              <tr><td>Resolved (window)</td>{chosen.map((p: any) => <td key={p.id}>{p.resolved}</td>)}</tr>
              <tr><td>Open overdue now</td>{chosen.map((p: any) => <td key={p.id}>{p.openOverdue}</td>)}</tr>
              <tr><td>Latest review</td>{chosen.map((p: any) => <td key={p.id}>{p.latestReview ? `${p.latestReview.rating}/5 (${p.latestReview.period})` : "—"}</td>)}</tr>
            </tbody></table>
          </div>
          <div className="tk-card tk-detail"><strong style={{ fontSize: 13 }}>SLA compliance % by month</strong>
            <Lines labels={labels} series={chosen.map((p: any, i: number) => ({ name: p.name, color: PALETTE[i], values: p.monthly.map((x: any) => x.slaPct) }))} /></div>
          <div className="tk-card tk-detail"><strong style={{ fontSize: 13 }}>Tickets resolved by month</strong>
            <Lines labels={labels} min={0} max={Math.max(5, ...chosen.flatMap((p: any) => p.monthly.map((x: any) => x.resolved)))} series={chosen.map((p: any, i: number) => ({ name: p.name, color: PALETTE[i], values: p.monthly.map((x: any) => x.resolved) }))} /></div>
        </>
      )}
      {chosen.length < 2 && <p className="tk-muted">Choose at least two people to compare.</p>}
    </div>
  );
}

/* ------------------------------ overview ------------------------------ */
export default function PerformancePage() {
  const [months, setMonths] = useState(12);
  const [tab, setTab] = useState<"overview" | "compare">("overview");
  const [open, setOpen] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [level, setLevel] = useState("");
  const [scoredOnly, setScoredOnly] = useState(false);
  const q = useQuery({ queryKey: ["perf-overview", months], queryFn: () => apiFetch<any>(`/performance/overview?months=${months}`), refetchInterval: poll(120000) });
  const people = q.data?.people ?? [];
  const levels = useMemo(() => [...new Set(people.map((p: any) => p.levelName || ROLE[p.role] || p.role))].sort(), [people]);
  const shown = people.filter((p: any) => (!search || p.name.toLowerCase().includes(search.toLowerCase())) && (!level || (p.levelName || ROLE[p.role] || p.role) === level) && (!scoredOnly || p.score !== null));

  if (open !== null) return <div className="tk-page"><Detail id={open} months={months} onBack={() => setOpen(null)} /></div>;
  const ds = q.data?.dataStatus;
  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <div><h1 className="tk-title" style={{ margin: 0 }}>Employee Performance</h1><div className="tk-muted" style={{ fontSize: 12 }}>Evidence-based. Scores come only from real tickets, tasks and customer ratings and are never stored or edited by hand.</div></div>
        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <label>Period <select value={months} onChange={(e) => setMonths(Number(e.target.value))}><option value={3}>3 months</option><option value={6}>6 months</option><option value={12}>12 months</option></select></label>
          <button type="button" className={`tk-btn ${tab === "overview" ? "tk-btn-primary" : ""}`} onClick={() => setTab("overview")}>Overview</button>
          <button type="button" className={`tk-btn ${tab === "compare" ? "tk-btn-primary" : ""}`} onClick={() => setTab("compare")}>Compare</button>
        </div>
      </div>
      {q.isLoading && <Loader2 className="animate-spin" size={18} />}
      {q.isError && <p className="tk-error" role="alert">Performance data could not be loaded.</p>}
      {ds && (
        <div className="tk-card tk-detail tk-muted" style={{ fontSize: 12 }}>
          <Info size={12} style={{ verticalAlign: -1 }} /> Based on {ds.tickets} tickets/complaints ({ds.resolvedInWindow} resolved in this period, {ds.ratingsInWindow} with a customer rating) and {ds.tasks} tasks. {ds.scored} of {ds.people} people have enough evidence for an overall score.
          {ds.closedWithoutResolvedTime > 0 && <> <strong>{ds.closedWithoutResolvedTime}</strong> closed ticket(s) have no resolved time and are not counted.</>}
        </div>
      )}
      {q.data && people.length === 0 && <div className="tk-card tk-detail">No employees with performance records were found. Scores appear once tickets or tasks are assigned to people.</div>}
      {q.data && people.length > 0 && tab === "compare" && <Compare people={people} months={months} labels={q.data.months} onOpen={setOpen} />}
      {q.data && people.length > 0 && tab === "overview" && (
        <div className="tk-card tk-detail" style={{ overflowX: "auto" }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
            <input placeholder="Search name" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select value={level} onChange={(e) => setLevel(e.target.value)}><option value="">All levels and roles</option>{levels.map((l: string) => <option key={l} value={l}>{l}</option>)}</select>
            <label><input type="checkbox" checked={scoredOnly} onChange={(e) => setScoredOnly(e.target.checked)} /> Only people with a score</label>
          </div>
          <table className="tk-table"><thead><tr><th>Name</th><th>Role / level</th><th>Score</th><th>Status</th><th>Evidence</th><th>Resolved</th><th>Overdue now</th><th>SLA % trend</th><th>Latest review</th></tr></thead><tbody>
            {shown.map((p: any) => (
              <tr key={p.id} style={{ cursor: "pointer" }} onClick={() => setOpen(p.id)}>
                <td><a href="#" onClick={(e) => { e.preventDefault(); setOpen(p.id); }}>{p.name}</a>{p.active ? "" : <span className="tk-muted"> (inactive)</span>}</td>
                <td>{ROLE[p.role] ?? p.role}{p.levelName ? ` · ${p.levelName}` : ""}</td>
                <td><Score v={p.score} /></td>
                <td><Pill band={p.band} /></td>
                <td>{p.coverage}%</td>
                <td>{p.resolved}</td>
                <td>{p.openOverdue}</td>
                <td style={{ minWidth: 120 }}><Spark values={p.monthly.map((x: any) => x.slaPct)} /></td>
                <td>{p.latestReview ? `${p.latestReview.rating}/5 · ${p.latestReview.period}` : "—"}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={9} className="tk-muted">No one matches the filters.</td></tr>}
          </tbody></table>
          <details style={{ marginTop: 8, fontSize: 12 }}><summary style={{ cursor: "pointer" }}>How scoring works</summary>
            <p>{q.data.scoring.note}</p>
            <p>NOC agents: SLA compliance 35, customer rating 25, resolved volume vs. their own level 20, task discipline 10, escalation rate 10. Managers (Operations Manager, Senior Operations Manager): team SLA compliance 35, team customer rating 20, team backlog health 25, own task discipline 20. The CEO, Director Operations and Cloud Administrator are not auto-scored.</p>
          </details>
        </div>
      )}
    </div>
  );
}

function Spark({ values }: { values: (number | null)[] }) {
  const pts = values.map((v, i) => (v === null ? null : [i, v]));
  const any = pts.some(Boolean);
  if (!any) return <span className="tk-muted" style={{ fontSize: 11 }}>no data</span>;
  const W = 110, H = 26, x = (i: number) => 2 + (values.length <= 1 ? 0 : (i * (W - 4)) / (values.length - 1)), y = (v: number) => 2 + (1 - v / 100) * (H - 4);
  const segs: string[] = []; let cur = "";
  values.forEach((v, i) => { if (v === null) { if (cur) segs.push(cur); cur = ""; } else cur += `${cur ? "L" : "M"}${x(i)},${y(v)}`; });
  if (cur) segs.push(cur);
  return <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">{segs.map((d, i) => <path key={i} d={d} fill="none" stroke="#2563eb" strokeWidth={1.8} />)}{values.map((v, i) => v !== null && <circle key={i} cx={x(i)} cy={y(v)} r={1.8} fill="#2563eb" />)}</svg>;
}
