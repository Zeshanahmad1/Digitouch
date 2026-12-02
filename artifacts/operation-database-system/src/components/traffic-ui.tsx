// @ts-nocheck
import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";
import { Field, Pill, btnCls, cardCls, inputCls, primaryBtnCls } from "./billing-ui";

export const today = () => new Date().toISOString().slice(0, 10);
export const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
export const fmt = (n: unknown, cur = "") => {
  const num = Number(n);
  if (!Number.isFinite(num)) return "—";
  const text = num.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cur ? `${cur} ${text}` : text;
};
export const int = (n: unknown) => {
  const num = Number(n);
  return Number.isFinite(num) ? Math.round(num).toLocaleString("en-GB") : "—";
};
export const pct = (n: unknown) => {
  const num = Number(n);
  return Number.isFinite(num) ? `${num.toFixed(2)}%` : "—";
};
export const when = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
};

export function tone(v: unknown): string {
  const s = String(v ?? "").toLowerCase();
  if (["ok", "a", "b", "good", "delivered", "approved", "resolved", "paid", "clean", "up", "operational"].includes(s)) return "emerald";
  if (["warn", "c", "amber", "pending", "proposed", "staging", "partly_paid", "degraded", "expired", "high"].includes(s)) return "amber";
  if (["crit", "d", "f", "red", "down", "rejected", "failed", "overdue", "blocked", "breach", "fake_dlr", "negative", "void"].includes(s)) return "red";
  return "slate";
}

export async function post<T = any>(path: string, body?: unknown, method: "POST" | "PUT" | "DELETE" = "POST"): Promise<T> {
  return apiFetch<T>(path, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

export function useApi<T = any>(path: string, deps: unknown[] = [], pollMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    apiFetch<T>(path)
      .then((res) => {
        if (!alive) return;
        setData(res);
        setError("");
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof Error ? err.message : "Could not load data.");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);

  useEffect(() => {
    if (!pollMs || pollMs <= 0) return;
    const id = window.setInterval(() => {
      if (!document.hidden) reload();
    }, pollMs);
    return () => window.clearInterval(id);
  }, [pollMs, reload]);

  return { data, loading, error, reload };
}

export function Msg({ m }: { m: { kind: "ok" | "err"; text: string } | null }) {
  if (!m) return null;
  return (
    <div
      role={m.kind === "err" ? "alert" : "status"}
      className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
        m.kind === "err"
          ? "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-200"
          : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200"
      }`}
    >
      {m.text}
    </div>
  );
}

export function Loading({ s }: { s: { loading?: boolean; error?: string; data?: unknown } }) {
  if (s.error) return <p className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs font-semibold text-red-700">{s.error}</p>;
  if (s.loading && !s.data) return <p className="text-xs text-muted-foreground">Loading…</p>;
  return null;
}

export function Card({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${cardCls} space-y-3`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-black text-foreground">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Table({ cols, rows, empty = "No rows." }: { cols: Array<[string, (row: any) => ReactNode, string?]>; rows: any[]; empty?: string }) {
  if (!rows || rows.length === 0) return <p className="text-xs text-muted-foreground">{empty}</p>;
  return (
    <div className="-mx-4 overflow-x-auto">
      <table className="min-w-full divide-y divide-border text-xs">
        <thead className="bg-muted/40">
          <tr>
            {cols.map(([h, , align], idx) => (
              <th key={idx} className={`px-3 py-2 font-bold uppercase tracking-wide text-muted-foreground ${align === "r" ? "text-right" : "text-left"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((r, ri) => (
            <tr key={r.id ?? ri} className="hover:bg-muted/30">
              {cols.map(([, render, align], ci) => (
                <td key={ci} className={`px-3 py-2 align-middle ${align === "r" ? "text-right tabular-nums" : "text-left"}`}>
                  {render(r)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function downloadFile(path: string, fallbackName: string) {
  const headers: Record<string, string> = {};
  const did = deviceId();
  if (did) headers["X-Device-Id"] = did;
  const res = await fetch(apiUrl(path), { credentials: "include", headers });
  if (!res.ok) throw new Error(`Download failed (${res.status}).`);
  const cd = res.headers.get("Content-Disposition") ?? "";
  const m = /filename="([^"]+)"/.exec(cd);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = m?.[1] || fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function Cockpit({ me }: { me: any }) {
  const [from, setFrom] = useState(daysAgo(7));
  const [to, setTo] = useState(today());
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const s = useApi(`/traffic/cockpit?from=${from}&to=${to}`, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <Field label="From"><input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="To"><input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={btnCls}
            onClick={() => downloadFile(`/traffic/board-pack.pdf?from=${from}&to=${to}`, `board-pack-${from}-${to}.pdf`).catch((e) => setMsg({ kind: "err", text: e.message }))}
          >
            Download Board Pack PDF
          </button>
          {me.can_manage_money && (
            <button
              type="button"
              className={primaryBtnCls}
              onClick={() => post("/traffic/board-pack/send").then((r) => setMsg({ kind: "ok", text: `Sent to ${(r.to ?? []).join(", ")}` })).catch((e) => setMsg({ kind: "err", text: e.message }))}
            >
              Send weekly pack
            </button>
          )}
        </div>
      </div>
      <Msg m={msg} />
      <Loading s={s} />
      {s.data && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className={cardCls}><p className="text-[11px] font-bold uppercase text-muted-foreground">Revenue</p><p className="mt-1 text-xl font-black tabular-nums">{fmt(s.data.kpis?.revenue, s.data.currency)}</p></div>
            <div className={cardCls}><p className="text-[11px] font-bold uppercase text-muted-foreground">Cost</p><p className="mt-1 text-xl font-black tabular-nums">{fmt(s.data.kpis?.cost, s.data.currency)}</p></div>
            <div className={cardCls}><p className="text-[11px] font-bold uppercase text-muted-foreground">Margin</p><p className="mt-1 text-xl font-black tabular-nums">{fmt(s.data.kpis?.margin, s.data.currency)} ({pct(s.data.kpis?.margin_pct)})</p></div>
            <div className={cardCls}><p className="text-[11px] font-bold uppercase text-muted-foreground">Traffic</p><p className="mt-1 text-xl font-black tabular-nums">{int(s.data.kpis?.volume)}</p></div>
            <div className={cardCls}><p className="text-[11px] font-bold uppercase text-muted-foreground">DLR %</p><p className="mt-1 text-xl font-black tabular-nums">{pct(s.data.kpis?.dlr_pct)}</p></div>
            <div className={cardCls}><p className="text-[11px] font-bold uppercase text-muted-foreground">Pending approvals</p><p className="mt-1 text-xl font-black tabular-nums">{int(s.data.risk?.approvals_pending)}</p></div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card title="Margin & leakage alerts">
              <Table
                cols={[
                  ["Client", (r) => r.client_id],
                  ["Network", (r) => `${r.mcc_mnc} ${r.country}`],
                  ["Margin", (r) => pct(r.margin_pct), "r"],
                  ["Type", (r) => <Pill tone={tone(r.kind)}>{r.kind}</Pill>],
                ]}
                rows={s.data.margin_alerts ?? []}
                empty="No margin alerts."
              />
            </Card>

            <Card title="Daily performance">
              <Table
                cols={[
                  ["Day", (r) => r.day],
                  ["Volume", (r) => int(r.volume), "r"],
                  ["Revenue", (r) => fmt(r.revenue, s.data.currency), "r"],
                  ["Margin", (r) => fmt(r.margin, s.data.currency), "r"],
                ]}
                rows={(s.data.daily ?? []).slice(-14).reverse()}
                empty="No traffic history yet."
              />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

export function Wallboard({ me }: { me: any }) {
  const s = useApi("/traffic/wallboard", [], 15000);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted-foreground">
          {s.data && `Last hour: ${int(s.data.last_hour?.delivered)} / ${int(s.data.last_hour?.submitted)} delivered · Open pages: ${int(s.data.open_pages)}`}
        </div>
        {me.can_manage_noc && (
          <button
            type="button"
            className={primaryBtnCls}
            onClick={() => post("/traffic/incidents/run").then((d) => { setMsg({ kind: "ok", text: `Checked routes: ${(d.incidents ?? []).length} active incident(s).` }); s.reload(); }).catch((e) => setMsg({ kind: "err", text: e.message }))}
          >
            Run incident check
          </button>
        )}
      </div>
      <Msg m={msg} />
      <Loading s={s} />
      <Card title="Vendor SMPP binds & live SLA">
        {s.data && (
          <Table
            cols={[
              ["Vendor", (r) => <strong>{r.vendor_id}</strong>],
              ["State", (r) => <Pill tone={tone(r.status)}>{r.status}</Pill>],
              ["Bind", (r) => <Pill tone={tone(r.bind)}>{r.bind}</Pill>],
              ["TPS", (r) => `${int(r.tps)} / ${int(r.tps_limit)}`, "r"],
              ["Queue", (r) => int(r.queue_depth), "r"],
              ["DLR %", (r) => pct(r.dlr_pct), "r"],
              ["Notes", (r) => <span className="text-xs text-muted-foreground">{(r.reasons ?? []).join(" · ") || "—"}</span>],
            ]}
            rows={s.data.vendors ?? []}
            empty="No active vendors."
          />
        )}
      </Card>
    </div>
  );
}

export function Traffic({ me }: { me: any }) {
  const [from, setFrom] = useState(daysAgo(7));
  const [to, setTo] = useState(today());
  const [groupBy, setGroupBy] = useState("day");
  const [csvText, setCsvText] = useState("");
  const [filename, setFilename] = useState("cdr.csv");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const summary = useApi(`/traffic/summary?from=${from}&to=${to}&group_by=${groupBy}`, []);
  const imports = useApi("/traffic/imports", []);

  const importNow = () => {
    post("/traffic/import", { text: csvText, filename, mode: "add" })
      .then((d) => {
        setMsg({ kind: "ok", text: `Imported ${d.accepted} row(s) into ${d.buckets} bucket(s).` });
        setCsvText("");
        summary.reload();
        imports.reload();
      })
      .catch((e) => setMsg({ kind: "err", text: e.message }));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="From"><input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Group by">
          <select className={inputCls} value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
            <option value="day">Day</option>
            <option value="client">Client</option>
            <option value="vendor">Vendor</option>
            <option value="country">Country</option>
            <option value="mcc">MCC-MNC</option>
          </select>
        </Field>
      </div>
      <Msg m={msg} />
      <Loading s={summary} />
      <Card title="Traffic summary">
        {summary.data && (
          <Table
            cols={[
              ["Group", (r) => r.key || r.day || r.client_id || r.vendor_id || r.country || r.mcc_mnc || "—"],
              ["Submitted", (r) => int(r.submitted), "r"],
              ["Delivered", (r) => int(r.delivered), "r"],
              ["Failed", (r) => int(r.failed), "r"],
              ["DLR %", (r) => pct(r.dlr_pct), "r"],
              ["Latency", (r) => (r.avg_latency_ms === null ? "—" : `${Math.round(r.avg_latency_ms / 1000)} s`), "r"],
            ]}
            rows={summary.data.rows ?? []}
            empty="No traffic records in this period."
          />
        )}
      </Card>

      {me.can_manage_noc && (
        <Card title="Import CDR / DLR CSV">
          <Field label="Filename"><input className={inputCls} value={filename} onChange={(e) => setFilename(e.target.value)} /></Field>
          <Field label="Paste CSV rows (header required)">
            <textarea className={`${inputCls} h-28 font-mono`} value={csvText} onChange={(e) => setCsvText(e.target.value)} placeholder="ts,client,vendor,mcc_mnc,parts,status,latency_ms" />
          </Field>
          <button type="button" className={primaryBtnCls} disabled={!csvText.trim()} onClick={importNow}>Import CDR</button>
        </Card>
      )}

      <Card title="Recent imports">
        {imports.data && (
          <Table
            cols={[
              ["When", (r) => when(r.at)],
              ["Source", (r) => r.name || r.source || "—"],
              ["Accepted", (r) => int(r.accepted), "r"],
              ["Range", (r) => `${r.from || "—"} → ${r.to || "—"}`],
              ["By", (r) => r.by || "—"],
            ]}
            rows={imports.data.imports ?? []}
            empty="No imports yet."
          />
        )}
      </Card>
    </div>
  );
}
