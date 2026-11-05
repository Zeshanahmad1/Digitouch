/**
 * Utility Center, panels that use the browser's clock/files or the server: world clock, currency, network diagnostics,
 * status center, QR labels, PDF tools and spreadsheet preview. Every figure shown here comes from a real source (the device clock,
 * the configured providers, the live API); when a source is unavailable the panel says so instead of showing a placeholder.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Moon, Printer, RefreshCw, Sun, X } from "lucide-react";
import encodeQR from "qr";
import { apiFetch } from "@/lib/api-fetch";
import { CopyButton } from "@/components/toolbar-bits";
import { ErrorLine, Grid, Label, Note, Panel2, Row, btn, field, humanSize, mono, primary, saveBytes, saveText } from "@/components/utility-ui";
import * as Ck from "@/lib/util-clock";
import * as Fx from "@/lib/util-fx";
import { dec, div, fixed, group, mul, int } from "@/lib/util-decimal";
import { parseCsv, parsePageRanges, toSafeCsv } from "@/lib/util-data";
import { htmlEscape } from "@/lib/util-security";

const errText = (e: unknown) => (e instanceof Error ? e.message : "That did not work. Try again.");
const when = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "—");
function useTicker(ms = 1000) { const [now, setNow] = useState(() => Date.now()); useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), ms); return () => window.clearInterval(t); }, [ms]); return now; }

/* ------------------------------------ world clock ------------------------------------ */
type City = { id: string; label: string };
const CITY_KEY = "ops-util-cities";
const loadCities = (): City[] => { try { const v = JSON.parse(localStorage.getItem(CITY_KEY) ?? "null"); if (Array.isArray(v)) { const ok = v.filter((c) => c && typeof c.label === "string" && typeof c.id === "string" && Ck.isZone(c.id)); if (ok.length) return ok.slice(0, 24); } } catch { /* storage unavailable */ } return Ck.DEFAULT_CITIES; };
const BIZ = { open: ["Typical office hours: open", "text-emerald-600"], closed: ["Typical office hours: closed", "text-muted-foreground"], weekend: ["Weekend", "text-amber-600"] } as const;

export function ClockTool() {
  const now = useTicker();
  const [cities, setCities] = useState<City[]>(loadCities);
  const [q, setQ] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10)); const [time, setTime] = useState("15:00"); const [zone, setZone] = useState(Ck.PINNED.id);
  const [picked, setPicked] = useState<string[]>(["Asia/Karachi", "Europe/London", "America/New_York"]);
  const save = (next: City[]) => { setCities(next); try { localStorage.setItem(CITY_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ } };
  const hits = useMemo(() => Ck.searchZones(q, 8), [q]);
  const pkOff = Ck.offsetMinutes(now, Ck.PINNED.id);
  const instant = Ck.zonedToInstant(date, time, zone);
  const overlap = useMemo(() => (picked.length > 1 ? Ck.overlapHours(date, picked) : []), [date, picked]);
  const diff = (tz: string) => { const d = (Ck.offsetMinutes(now, tz) - pkOff) / 60; return d === 0 ? "same as Pakistan" : `${d > 0 ? "+" : ""}${Number.isInteger(d) ? d : d.toFixed(1)} h vs Pakistan`; };
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <section className="rounded-2xl border border-primary/40 bg-primary/5 p-4" aria-label="Pakistan time">
          <p className="text-[11px] font-black uppercase tracking-[.14em] text-primary">📌 {Ck.PINNED.label}</p>
          <p className="mt-1 font-mono text-4xl font-black tabular-nums">{Ck.timeIn(now, Ck.PINNED.id, true)}</p>
          <p className="text-xs font-semibold text-muted-foreground">{Ck.dateIn(now, Ck.PINNED.id)} · {Ck.offsetLabel(pkOff)} · PKT</p>
        </section>
        <section className="rounded-2xl border border-border bg-card p-4" aria-label="UTC time">
          <p className="text-[11px] font-black uppercase tracking-[.14em] text-muted-foreground">UTC reference</p>
          <p className="mt-1 font-mono text-4xl font-black tabular-nums">{Ck.timeIn(now, "UTC", true)}</p>
          <p className="text-xs font-semibold text-muted-foreground">{Ck.dateIn(now, "UTC")} · UTC+00:00</p>
        </section>
      </div>
      <Panel2 title="City clocks">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {cities.map((c, i) => { const day = Ck.isDay(now, c.id); const b = BIZ[Ck.businessState(now, c.id)]; return (
            <div key={`${c.id}-${c.label}-${i}`} className="rounded-xl border border-border bg-background p-3">
              <div className="flex items-start justify-between gap-2"><div><p className="text-sm font-extrabold">{c.label}</p><p className="text-[11px] text-muted-foreground">{c.id.replace(/_/g, " ")}</p></div>
                <div className="flex items-center gap-1" title={day ? "Daytime (06:00–18:00)" : "Night"}>{day ? <Sun size={14} aria-label="Daytime" className="text-amber-500" /> : <Moon size={14} aria-label="Night" className="text-indigo-400" />}
                  <button type="button" aria-label={`Remove ${c.label}`} className="rounded p-0.5 hover:bg-muted" onClick={() => save(cities.filter((_, j) => j !== i))}><X size={13} /></button></div></div>
              <p className="mt-1 font-mono text-2xl font-black tabular-nums">{Ck.timeIn(now, c.id)}</p>
              <p className="text-[11px] font-semibold text-muted-foreground">{Ck.dateIn(now, c.id)} · {Ck.offsetLabel(Ck.offsetMinutes(now, c.id))}</p>
              <p className="text-[11px] font-semibold">{diff(c.id)}</p><p className={`text-[11px] font-bold ${b[1]}`}>{b[0]}</p>
            </div>); })}
        </div>
        <Label text="Add a city or time zone" hint="Search by IANA name, for example Karachi, Lagos, Sao_Paulo or America/Chicago. Daylight saving is applied automatically."><input className={field} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" /></Label>
        {hits.length > 0 && <div className="flex flex-wrap gap-2">{hits.map((z) => <button key={z} type="button" className={btn} onClick={() => { save([...cities, { id: z, label: z.split("/").pop()!.replace(/_/g, " ") }].slice(0, 24)); setQ(""); }}>+ {z}</button>)}</div>}
        <button type="button" className={btn} onClick={() => save(Ck.DEFAULT_CITIES)}>Reset to default cities</button>
        <p className="text-[11px] text-muted-foreground">Day/night uses 06:00–18:00 local time, not real sunrise. Office-hour hints assume Monday–Friday, 09:00–18:00; weekends and hours differ by country.</p>
      </Panel2>
      <Panel2 title="Meeting time converter">
        <Grid cols={3}>
          <Label text="Date"><input type="date" className={mono} value={date} onChange={(e) => setDate(e.target.value)} /></Label>
          <Label text="Time"><input type="time" className={mono} value={time} onChange={(e) => setTime(e.target.value)} /></Label>
          <Label text="In time zone"><select className={field} value={zone} onChange={(e) => setZone(e.target.value)}>{[...new Set([Ck.PINNED.id, ...cities.map((c) => c.id)])].map((z) => <option key={z} value={z}>{z}</option>)}</select></Label>
        </Grid>
        {instant === null ? <ErrorLine text="Enter a valid date and time." /> : (
          <div className="overflow-auto rounded-lg border border-border"><table className="w-full text-left text-xs"><thead className="bg-muted/60"><tr><th className="p-2">Show</th><th className="p-2">City</th><th className="p-2">Local time</th><th className="p-2">Day</th></tr></thead>
            <tbody>{cities.map((c, i) => <tr key={`${c.id}${i}`} className="border-t border-border/60"><td className="p-2"><input type="checkbox" aria-label={`Include ${c.label} in the overlap check`} checked={picked.includes(c.id)} onChange={(e) => setPicked(e.target.checked ? [...new Set([...picked, c.id])] : picked.filter((x) => x !== c.id))} /></td>
              <td className="p-2 font-bold">{c.label}</td><td className="p-2 font-mono">{Ck.timeIn(instant, c.id)} <span className="text-muted-foreground">({Ck.offsetLabel(Ck.offsetMinutes(instant, c.id))})</span></td><td className="p-2">{Ck.dateIn(instant, c.id)}</td></tr>)}</tbody></table></div>
        )}
        {picked.length > 1 && (<div><p className="mb-1 text-xs font-bold">Hours when everyone ticked is in typical office hours (hours are in {picked[0]}):</p>
          <div className="grid grid-cols-12 gap-1" role="list">{Array.from({ length: 24 }, (_, h) => <span role="listitem" key={h} className={`rounded py-1 text-center font-mono text-[11px] font-bold ${overlap.includes(h) ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>{String(h).padStart(2, "0")}</span>)}</div>
          {!overlap.length && <p className="mt-1 text-xs text-amber-600">No shared office hours on that date for the selected cities.</p>}</div>)}
      </Panel2>
    </div>
  );
}

/* ------------------------------------- currency ------------------------------------- */
type FxPayload = Fx.FxPayload & { disclaimer?: string };
type History = { provider: string; points: { date: string; rate: string }[] };
const COMMON = ["USD", "EUR", "GBP", "AED", "SAR", "CNY", "INR", "CAD", "AUD", "JPY", "SGD", "TRY"];

export function CurrencyTool({ isStaff }: { isStaff: boolean }) {
  const [data, setData] = useState<FxPayload | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState("1000"); const [from, setFrom] = useState("PKR"); const [to, setTo] = useState("USD"); const [q, setQ] = useState("");
  const [hist, setHist] = useState<History | null>(null); const [histErr, setHistErr] = useState<string | null>(null); const [days, setDays] = useState(30);
  const load = useCallback(async (refresh = false) => { setBusy(true); try { setData(await apiFetch<FxPayload>(`/my/utility/fx${refresh ? "?refresh=1" : ""}`)); setErr(null); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } }, []);
  useEffect(() => { void load(); }, [load]);
  const codes = useMemo(() => Object.keys(data?.rates ?? {}).sort(), [data]);
  const shown = useMemo(() => { const w = q.trim().toLowerCase(); return w ? codes.filter((c) => c.toLowerCase().includes(w) || Fx.currencyName(c, data?.names?.[c]).toLowerCase().includes(w)) : codes; }, [codes, q, data]);
  const out = data ? Fx.convertMoney(data.rates, amount, from, to) : null;
  const swap = () => { setFrom(to); setTo(from); };
  const loadHistory = async () => {
    setHist(null); setHistErr(null);
    const end = new Date(), start = new Date(Date.now() - days * 86_400_000);
    try { setHist(await apiFetch<History>(`/my/utility/fx/history?base=${from}&quote=${to}&from=${start.toISOString().slice(0, 10)}&to=${end.toISOString().slice(0, 10)}`)); } catch (e) { setHistErr(errText(e)); }
  };
  const Pick = ({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) => (
    <Label text={label}><select className={field} value={value} onChange={(e) => onChange(e.target.value)}>{(shown.includes(value) ? shown : [value, ...shown]).map((c) => <option key={c} value={c}>{c} — {Fx.currencyName(c, data?.names?.[c])}</option>)}</select></Label>);
  const pts = hist?.points ?? [];
  const nums = pts.map((p) => Number(p.rate)); const lo = Math.min(...nums), hi = Math.max(...nums);
  return (
    <div className="space-y-4">
      <Note>Indicative rates for reference only. They are not used for invoices, payments or locked transaction rates, and nothing here changes any financial record.</Note>
      {err && <Note tone="red">{err}</Note>}
      {data?.stale && <Note tone="amber"><b>Cached rates:</b> {data.staleReason}</Note>}
      {data && (
        <Panel2 title="Currency converter" right={<button type="button" className={btn} disabled={busy} onClick={() => void load(true)} title={isStaff ? "Fetch fresh rates now" : "Reload"}><RefreshCw size={13} className={busy ? "animate-spin" : ""} />Refresh</button>}>
          <Grid cols={3}>
            <Label text="Amount"><input className={mono} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Label>
            <Pick value={from} onChange={setFrom} label="From" /><Pick value={to} onChange={setTo} label="To" />
          </Grid>
          <div className="flex flex-wrap items-end gap-2"><button type="button" className={btn} onClick={swap}>⇄ Swap</button><input aria-label="Search currencies" className={`${field} max-w-xs`} placeholder="Search currency code or name…" value={q} onChange={(e) => setQ(e.target.value)} /><span className="text-[11px] text-muted-foreground">{shown.length} of {codes.length} currencies from the provider</span></div>
          {out && ("error" in out ? <ErrorLine text={out.error} /> : <>
            <p className="text-2xl font-black tabular-nums">{group(fixed(dec(amount)!, Fx.currencyDigits(from)))} {from} = {Fx.showMoney(out.value, to)} {to}</p>
            <Row k={`1 ${from}`} v={`${Fx.showRate(out.rate)} ${to}`} /><Row k={`1 ${to}`} v={`${Fx.showRate(div(int(1), out.rate))} ${from}`} />
          </>)}
        </Panel2>
      )}
      {data && (
        <Panel2 title={`1 ${from} in common currencies`}>
          <div className="grid gap-2 sm:grid-cols-3">{COMMON.filter((c) => c !== from && data.rates[c]).map((c) => { const r = Fx.crossRate(data.rates, from, c); return <div key={c} className="rounded-lg border border-border p-2 text-xs"><b>{c}</b><p className="font-mono">{r ? Fx.showRate(r) : "—"}</p></div>; })}</div>
        </Panel2>
      )}
      {data && (
        <Panel2 title="Source & freshness">
          <Row k="Provider" v={data.provider} copy={false} /><Row k="Provider's last update" v={when(data.providerUpdatedAt)} copy={false} /><Row k="Fetched by this server" v={`${when(data.fetchedAt)} (${data.ageMinutes} min ago)`} copy={false} />
          <Row k="Base currency" v={data.base} copy={false} />{data.terms && <p className="text-[11px] text-muted-foreground">Terms: <a className="underline" href={data.terms} target="_blank" rel="noreferrer noopener">{data.terms}</a></p>}
        </Panel2>
      )}
      <Panel2 title="Historical rates">
        <p className="text-xs text-muted-foreground">Uses a separate reference-rate provider and only for the pairs it covers (it does not cover every currency, including PKR). If a pair is missing you will see that here, never an estimate.</p>
        <div className="flex flex-wrap items-end gap-2"><Label text="Period"><select className={field} value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 30, 90, 180, 365].map((d) => <option key={d} value={d}>Last {d} days</option>)}</select></Label><button type="button" className={primary} onClick={() => void loadHistory()}>Show {from}/{to} history</button></div>
        <ErrorLine text={histErr} />
        {pts.length > 1 && (<div>
          <svg role="img" aria-label={`${from} to ${to} rate history`} viewBox="0 0 300 80" className="h-24 w-full rounded-lg border border-border bg-background"><polyline fill="none" stroke="hsl(var(--primary))" strokeWidth="1.6" points={pts.map((p, i) => `${(i / (pts.length - 1)) * 296 + 2},${hi === lo ? 40 : 76 - ((Number(p.rate) - lo) / (hi - lo)) * 72}`).join(" ")} /></svg>
          <p className="text-xs text-muted-foreground">{pts[0].date}: {pts[0].rate} → {pts[pts.length - 1].date}: {pts[pts.length - 1].rate} · low {lo} · high {hi} · source {hist!.provider}</p></div>)}
      </Panel2>
    </div>
  );
}

/* --------------------------------- network diagnostics --------------------------------- */
type NetCfg = { ports: number[]; maxPorts: number; internalTargetsAllowed: boolean; rule: string };
export function DiagnosticsTool() {
  const [cfg, setCfg] = useState<NetCfg | null>(null); const [tab, setTab] = useState<"dns" | "ping" | "tcp" | "ip">("dns");
  const [host, setHost] = useState(""); const [type, setType] = useState("A"); const [ports, setPorts] = useState<number[]>([443]); const [ip, setIp] = useState("");
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [res, setRes] = useState<any>(null);
  useEffect(() => { apiFetch<NetCfg>("/my/utility/net/config").then(setCfg).catch((e) => setErr(errText(e))); }, []);
  const run = async (path: string, body: object) => { setBusy(true); setErr(null); setRes(null); try { setRes(await apiFetch(`/my/utility/net/${path}`, { method: "POST", body: JSON.stringify(body) })); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } };
  const tabs = [["dns", "DNS lookup"], ["ping", "Ping"], ["tcp", "TCP port check"], ["ip", "Public IP info"]] as const;
  return (
    <div className="space-y-4">
      <Note>{cfg?.rule ?? "Public internet addresses only."} Checks run from the server, are limited per person and are logged (who, tool, target). Only use targets you are authorised to test.</Note>
      <div className="flex flex-wrap gap-2">{tabs.map(([k, l]) => <button key={k} type="button" className={tab === k ? primary : btn} onClick={() => { setTab(k); setRes(null); setErr(null); }}>{l}</button>)}</div>
      <Panel2>
        {tab !== "ip" && <Label text={tab === "dns" ? "Host name (or IP for reverse lookup)" : "Host name or public IP address"}><input className={mono} value={host} onChange={(e) => setHost(e.target.value)} placeholder="example.com" autoCapitalize="none" spellCheck={false} /></Label>}
        {tab === "dns" && <Label text="Record type"><select className={field} value={type} onChange={(e) => setType(e.target.value)}>{["A", "AAAA", "MX", "NS", "TXT", "CNAME", "SOA", "PTR"].map((t) => <option key={t}>{t}</option>)}</select></Label>}
        {tab === "tcp" && <div><p className="text-xs font-bold">Ports (up to {cfg?.maxPorts ?? 5})</p><div className="mt-1 flex flex-wrap gap-1.5">{(cfg?.ports ?? []).map((p) => <button key={p} type="button" aria-pressed={ports.includes(p)} className={`rounded-md border px-2 py-1 font-mono text-xs font-bold ${ports.includes(p) ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"}`} onClick={() => setPorts(ports.includes(p) ? ports.filter((x) => x !== p) : [...ports, p].slice(0, cfg?.maxPorts ?? 5))}>{p}</button>)}</div></div>}
        {tab === "ip" && <Label text="IP address" hint="Leave empty to see the address the server sees for you."><input className={mono} value={ip} onChange={(e) => setIp(e.target.value)} placeholder="8.8.8.8" /></Label>}
        <button type="button" className={primary} disabled={busy || (tab !== "ip" && !host.trim()) || (tab === "tcp" && !ports.length)} onClick={() => void run(tab === "dns" ? "dns" : tab === "ping" ? "ping" : tab === "tcp" ? "tcp" : "ip-info", tab === "dns" ? { name: host, type } : tab === "ip" ? { ip } : tab === "tcp" ? { target: host, ports } : { target: host })}>{busy ? "Working…" : "Run"}</button>
      </Panel2>
      <ErrorLine text={err} />
      {res && tab === "dns" && <Panel2 title={`${res.type} records for ${res.name}`}>{res.answers.length ? res.answers.map((a: string, i: number) => <Row key={i} k={`#${i + 1}`} v={a} />) : <p className="text-sm text-muted-foreground">{res.note ?? "No records."}</p>}{res.hiddenPrivate && <p className="text-[11px] text-muted-foreground">Private addresses in the answer are hidden for your role.</p>}<p className="text-[11px] text-muted-foreground">{res.ms} ms</p></Panel2>}
      {res && tab === "ping" && <Panel2 title={`Ping ${res.address}`}><Row k="Sent / received" v={`${res.sent} / ${res.received}`} copy={false} /><Row k="Packet loss" v={`${res.lossPct}%`} copy={false} /><Row k="Min / avg / max" v={res.avgMs === null ? "no replies" : `${res.minMs} / ${res.avgMs} / ${res.maxMs} ms`} copy={false} /></Panel2>}
      {res && tab === "tcp" && <Panel2 title={`TCP checks to ${res.address}`}>{res.results.map((r: any) => <Row key={r.port} k={`Port ${r.port}`} v={r.state === "open" ? `open (${r.ms} ms)` : r.state === "closed" ? "closed (refused)" : r.state === "timeout" ? "no answer (filtered or down)" : "error"} copy={false} />)}<p className="text-[11px] text-muted-foreground">“Open” only proves a TCP connection was accepted from this server's network, not that the service works end to end.</p></Panel2>}
      {res && tab === "ip" && <Panel2 title={`${res.ip}${res.own ? " (your address as the server sees it)" : ""}`}>{res.public === false ? <p className="text-sm">{res.note}</p> : <>
        {res.reverseDns?.length > 0 && <Row k="Reverse DNS" v={res.reverseDns.join(", ")} />}{res.network && <Row k="Network name" v={res.network} />}{res.organizations?.length > 0 && <Row k="Organisation" v={res.organizations.join(", ")} />}{res.range && <Row k="Allocated range" v={res.range} />}{res.country && <Row k="Registered country" v={res.country} copy={false} />}{res.source && <p className="text-[11px] text-muted-foreground">Source: {res.source} (RDAP). Registered country is where the block is registered, not an exact physical location.</p>}</>}</Panel2>}
    </div>
  );
}

/* ----------------------------------- status center ----------------------------------- */
type StatusRow = { id: number; name: string; category: string; status: string; reason: string; lastCheckAt: string | null; lastSuccessAt: string | null; lastError: string | null; latencyMs: number | null };
type Status = { generatedAt: string; api: { state: string; reasons: string[]; requests15m: number; errors5xx15m: number; p95Ms: number; note: string | null }; database: { state: string; reasons: string[]; live: { ok: boolean; ms: number | null; error: string | null }; sampler: { ok: boolean; ms: number; at: string } | null }; application: { startedAt: string; uptimeMinutes: number }; connectors: StatusRow[]; monitoringSources: StatusRow[]; alarms: { firing: number; p1p2: number; link: string }; providerSettings?: Record<string, unknown> };
const TONE: Record<string, string> = { healthy: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", connected: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", degraded: "bg-amber-500/15 text-amber-800 dark:text-amber-300", down: "bg-red-500/15 text-red-700 dark:text-red-300", failed: "bg-red-500/15 text-red-700 dark:text-red-300" };
const Badge = ({ s }: { s: string }) => <span className={`rounded-full px-2 py-0.5 text-[11px] font-black uppercase ${TONE[s] ?? "bg-muted text-muted-foreground"}`}>{s === "unconfigured" ? "not verified" : s}</span>;

export function StatusTool({ go }: { go: (href: string) => void }) {
  const [s, setS] = useState<Status | null>(null); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { setBusy(true); try { setS(await apiFetch<Status>("/my/utility/status")); setErr(null); } catch (e) { setErr(errText(e)); } finally { setBusy(false); } }, []);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 60_000); return () => window.clearInterval(t); }, [load]);
  const list = (title: string, rows: StatusRow[], empty: string) => (
    <Panel2 title={title}>{rows.length ? rows.map((r) => (
      <div key={r.id} className="rounded-lg border border-border p-2.5 text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{r.name}</b><Badge s={r.status} /></div>
        <p className="mt-1 text-muted-foreground">{r.reason}</p><p className="mt-1">Last check: {when(r.lastCheckAt)} · last success: {when(r.lastSuccessAt)}{r.latencyMs !== null ? ` · ${r.latencyMs} ms` : ""}</p>{r.lastError && <p className="font-semibold text-red-600">Error: {r.lastError}</p>}</div>)) : <p className="text-sm text-muted-foreground">{empty}</p>}</Panel2>);
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">{s ? `Checked ${when(s.generatedAt)} · refreshes every minute` : "Checking…"}</p><button type="button" className={btn} disabled={busy} onClick={() => void load()}><RefreshCw size={13} className={busy ? "animate-spin" : ""} />Check now</button></div>
      <ErrorLine text={err} />
      {s && (<>
        <Note>Nothing is shown as healthy unless it was actually measured or tested. “Not verified” means it was never tested, or the test is not possible.</Note>
        <div className="grid gap-3 sm:grid-cols-3">
          <Panel2 title="API"><Badge s={s.api.state} /><p className="text-xs">{s.api.requests15m} requests in 15 min · {s.api.errors5xx15m} server errors · p95 {s.api.p95Ms} ms</p>{s.api.reasons.map((r) => <p key={r} className="text-[11px] text-muted-foreground">{r}</p>)}{s.api.note && <p className="text-[11px] text-amber-600">{s.api.note}</p>}</Panel2>
          <Panel2 title="Database"><Badge s={s.database.live.ok ? (s.database.state === "unknown" ? "healthy" : s.database.state) : "down"} /><p className="text-xs">Live query: {s.database.live.ok ? `answered in ${s.database.live.ms} ms` : s.database.live.error}</p>{s.database.sampler && <p className="text-[11px] text-muted-foreground">Last sampler check {when(s.database.sampler.at)}: {s.database.sampler.ok ? `${s.database.sampler.ms} ms` : "failed"}</p>}</Panel2>
          <Panel2 title="Application"><Badge s="healthy" /><p className="text-xs">Answering this request. Running for {Math.floor(s.application.uptimeMinutes / 60)}h {s.application.uptimeMinutes % 60}m (since {when(s.application.startedAt)}).</p></Panel2>
        </div>
        <Panel2 title="Alarms & incidents"><p className="text-sm"><b>{s.alarms.firing}</b> firing alarms, <b>{s.alarms.p1p2}</b> of them P1/P2.</p><button type="button" className={btn} onClick={() => go(s.alarms.link)}>Open Alarms</button></Panel2>
        {list("Connectors", s.connectors, "No connectors are configured yet.")}
        {list("Monitoring sources", s.monitoringSources, "No monitoring source (Zabbix / Prometheus / Grafana) is configured yet.")}
        {s.providerSettings && <Panel2 title="Provider settings (read-only, Cloud Administrator)">{Object.entries(s.providerSettings).filter(([k]) => k !== "note").map(([k, v]) => <Row key={k} k={k} v={Array.isArray(v) ? v.join(", ") : String(v)} copy={false} />)}<p className="text-[11px] text-muted-foreground">{String(s.providerSettings.note ?? "")}</p></Panel2>}
      </>)}
    </div>
  );
}

/* ------------------------------------- QR labels ------------------------------------- */
type Signed = { kind: string; id: number; sig: string; title: string; subtitle: string };
type Verified = { valid: boolean; found?: boolean; reason?: string; kind?: string; id?: number; title?: string; subtitle?: string; href?: string };
export function QrTool({ go, initialRef }: { go: (href: string) => void; initialRef: string }) {
  const [kind, setKind] = useState<"ticket" | "asset">("ticket"); const [id, setId] = useState(""); const [out, setOut] = useState<Signed | null>(null); const [img, setImg] = useState(""); const [err, setErr] = useState<string | null>(null);
  const [scan, setScan] = useState(initialRef); const [ver, setVer] = useState<Verified | null>(null); const [cam, setCam] = useState(false); const [camErr, setCamErr] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const link = out ? `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/utility-center?tool=qr&ref=${out.kind}.${out.id}.${out.sig}` : "";
  const make = async () => {
    setErr(null); setOut(null); setImg("");
    try { const r = await apiFetch<Signed>("/my/utility/qr/sign", { method: "POST", body: JSON.stringify({ kind, id: Number(id) }) }); setOut(r);
      setImg(encodeQR(`${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/utility-center?tool=qr&ref=${r.kind}.${r.id}.${r.sig}`, "data-url", { scale: 6 }));
    } catch (e) { setErr(errText(e)); }
  };
  const check = useCallback(async (text: string) => {
    setVer(null); setErr(null);
    const ref = /[?&]ref=([^&#\s]+)/.exec(text)?.[1] ?? text.trim();
    try { setVer(await apiFetch<Verified>("/my/utility/qr/verify", { method: "POST", body: JSON.stringify({ ref: decodeURIComponent(ref) }) })); } catch (e) { setErr(errText(e)); }
  }, []);
  useEffect(() => { if (initialRef) void check(initialRef); }, [initialRef, check]);
  useEffect(() => {
    if (!cam) return; let stop = false; let stream: MediaStream | null = null;
    (async () => {
      const BD = (window as any).BarcodeDetector;
      if (!BD) { setCamErr("This browser cannot read QR codes from the camera. Paste the link instead, or use your phone's camera app."); setCam(false); return; }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (video.current) { video.current.srcObject = stream; await video.current.play(); }
        const det = new BD({ formats: ["qr_code"] });
        const tick = async () => { if (stop || !video.current) return; try { const f = await det.detect(video.current); if (f[0]?.rawValue) { setScan(f[0].rawValue); setCam(false); void check(f[0].rawValue); return; } } catch { /* frame not ready */ } window.setTimeout(tick, 250); };
        void tick();
      } catch { setCamErr("The camera could not be opened. Allow camera access, or paste the link instead."); setCam(false); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [cam, check]);
  const printLabel = () => {
    if (!out || !img) return; const w = window.open("", "_blank", "width=420,height=520"); if (!w) { setErr("Allow pop-ups to print the label."); return; }
    w.document.write(`<!doctype html><title>Label</title><body style="font-family:sans-serif;text-align:center;margin:16px"><img src="${img}" width="220" height="220" alt="QR code"><h3 style="margin:6px 0">${htmlEscape(out.title)}</h3><p style="margin:0;font-size:12px">${htmlEscape(out.kind.toUpperCase())} #${out.id} · ${htmlEscape(out.subtitle)}</p><script>window.onload=()=>window.print()</script></body>`); w.document.close();
  };
  return (
    <div className="space-y-4">
      <Panel2 title="Create a QR label">
        <Grid><Label text="What for"><select className={field} value={kind} onChange={(e) => setKind(e.target.value as "ticket" | "asset")}><option value="ticket">Ticket reference</option><option value="asset">Device / asset (existing inventory record)</option></select></Label><Label text={kind === "ticket" ? "Ticket ID (number)" : "Asset ID (number)"} hint="Uses the existing record's ID; no new record is created."><input className={mono} inputMode="numeric" value={id} onChange={(e) => setId(e.target.value)} /></Label></Grid>
        <button type="button" className={primary} disabled={!/^\d+$/.test(id)} onClick={() => void make()}>Create QR</button>
        {out && img && <div className="flex flex-wrap items-center gap-4"><img src={img} alt={`QR code for ${out.kind} ${out.id}`} width={160} height={160} className="rounded-lg border border-border bg-white p-1" /><div className="space-y-2 text-sm"><p className="font-extrabold">{out.title}</p><p className="text-xs text-muted-foreground">{out.subtitle}</p><div className="flex flex-wrap gap-2"><button type="button" className={btn} onClick={printLabel}><Printer size={13} />Print label</button><a className={btn} href={img} download={`${out.kind}-${out.id}-qr.png`}><Download size={13} />PNG</a><CopyButton text={link} label="Copy link" /></div></div></div>}
        <p className="text-[11px] text-muted-foreground">The code holds only a link and a tamper-proof signature. Scanning it opens the record only for people who may open it.</p>
      </Panel2>
      <Panel2 title="Scan or verify a code">
        <div className="flex flex-wrap gap-2"><button type="button" className={btn} onClick={() => { setCamErr(null); setCam(!cam); }}>{cam ? "Stop camera" : "Scan with camera"}</button></div>
        {cam && <video ref={video} className="max-h-64 w-full rounded-lg border border-border bg-black" playsInline muted aria-label="Camera preview" />}
        <ErrorLine text={camErr} />
        <Label text="Or paste the scanned link / reference"><input className={mono} value={scan} onChange={(e) => setScan(e.target.value)} placeholder="https://…/utility-center?tool=qr&ref=ticket.12.…" /></Label>
        <button type="button" className={primary} disabled={!scan.trim()} onClick={() => void check(scan)}>Verify</button>
        <ErrorLine text={err} />
        {ver && (ver.valid ? (ver.found ? <Note tone="green"><b>Genuine code.</b> {ver.kind} #{ver.id}: {ver.title} ({ver.subtitle}) <button type="button" className={`${primary} ml-2`} onClick={() => go(ver.href!)}>Open record</button></Note> : <Note tone="amber">{ver.reason}</Note>) : <Note tone="red">{ver.reason}</Note>)}
      </Panel2>
    </div>
  );
}

/* ----------------------------------- PDF tools ----------------------------------- */
const PDF_MAX = 25 * 1024 * 1024;
async function readPdfFile(f: File): Promise<Uint8Array> {
  if (f.size > PDF_MAX) throw new Error(`${f.name} is larger than 25 MB.`);
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== "%PDF-") throw new Error(`${f.name} is not a PDF file.`);
  return bytes;
}
async function loadPdf(bytes: Uint8Array, name: string) {
  const { PDFDocument } = await import("pdf-lib");
  try { return await PDFDocument.load(bytes); } catch (e) { throw new Error(/encrypt/i.test(errText(e)) ? `${name} is password-protected. Remove the password first.` : `${name} could not be read (it may be damaged).`); }
}
type Made = { name: string; bytes: Uint8Array; note: string };
const Outputs = ({ list }: { list: Made[] }) => (<>{list.map((m) => <div key={m.name} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2 text-xs"><span><b>{m.name}</b> · {humanSize(m.bytes.length)} · {m.note}</span><button type="button" className={primary} onClick={() => saveBytes(m.name, m.bytes, "application/pdf")}><Download size={13} />Download</button></div>)}</>);

export function PdfTool() {
  const [mode, setMode] = useState<"merge" | "split" | "compress" | "image">("merge");
  const [files, setFiles] = useState<File[]>([]); const [spec, setSpec] = useState("1-3"); const [every, setEvery] = useState("0"); const [quality, setQuality] = useState(70); const [maxW, setMaxW] = useState(1600); const [strong, setStrong] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [made, setMade] = useState<Made[]>([]);
  const pick = (list: FileList | null) => { setMade([]); setErr(null); const next = Array.from(list ?? []).slice(0, 20); const bad = next.find((f) => (mode === "image" ? !/^image\/(jpeg|png)$/.test(f.type) : f.type !== "application/pdf" && !/\.pdf$/i.test(f.name))); if (bad) { setErr(mode === "image" ? `${bad.name} is not a JPG or PNG image.` : `${bad.name} is not a PDF.`); setFiles([]); return; } setFiles(mode === "merge" || mode === "image" ? [...files, ...next].slice(0, 20) : next.slice(0, 1)); };
  const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= files.length) return; const n = [...files]; [n[i], n[j]] = [n[j], n[i]]; setFiles(n); };
  const run = async () => {
    setBusy(true); setErr(null); setMade([]);
    try {
      const { PDFDocument } = await import("pdf-lib");
      if (mode === "merge") {
        if (files.length < 2) throw new Error("Choose at least two PDFs.");
        const out = await PDFDocument.create(); let pages = 0;
        for (const f of files) { const src = await loadPdf(await readPdfFile(f), f.name); const copied = await out.copyPages(src, src.getPageIndices()); copied.forEach((p: any) => out.addPage(p)); pages += copied.length; }
        setMade([{ name: "merged.pdf", bytes: await out.save(), note: `${files.length} files, ${pages} pages` }]);
      } else if (mode === "split") {
        const f = files[0]; if (!f) throw new Error("Choose a PDF.");
        const orig = await readPdfFile(f); const src = await loadPdf(orig, f.name); const total = src.getPageCount(); const base = f.name.replace(/\.pdf$/i, "");
        const n = Number(every);
        if (n > 0) {
          if (!Number.isInteger(n)) throw new Error("Pages per file must be a whole number.");
          const parts = Math.ceil(total / n); if (parts > 30) throw new Error(`That would create ${parts} files. Choose a larger number (maximum 30 files).`);
          const list: Made[] = [];
          for (let p = 0; p < total; p += n) { const out = await PDFDocument.create(); const idx = Array.from({ length: Math.min(n, total - p) }, (_, k) => p + k); (await out.copyPages(src, idx)).forEach((pg: any) => out.addPage(pg)); list.push({ name: `${base}-part${list.length + 1}.pdf`, bytes: await out.save(), note: `pages ${idx[0] + 1}–${idx[idx.length - 1] + 1}` }); }
          setMade(list);
        } else {
          const r = parsePageRanges(spec, total); if ("error" in r) throw new Error(r.error);
          const out = await PDFDocument.create(); (await out.copyPages(src, r.pages)).forEach((pg: any) => out.addPage(pg));
          setMade([{ name: `${base}-extract.pdf`, bytes: await out.save(), note: `${r.pages.length} of ${total} pages` }]);
        }
      } else if (mode === "compress") {
        const f = files[0]; if (!f) throw new Error("Choose a PDF.");
        const orig = await readPdfFile(f); const src = await loadPdf(orig, f.name);
        if (!strong) {
          src.setTitle(""); src.setAuthor(""); src.setSubject(""); src.setKeywords([]); src.setProducer(""); src.setCreator("");
          const bytes = await src.save({ useObjectStreams: true });
          const saved = orig.length - bytes.length;
          setMade([{ name: f.name.replace(/\.pdf$/i, "") + "-optimized.pdf", bytes: saved > 0 ? bytes : orig, note: saved > 0 ? `${humanSize(orig.length)} → ${humanSize(bytes.length)} (${Math.round((saved / orig.length) * 100)}% smaller)` : "no saving possible, original kept" }]);
          if (saved <= 0 || saved / orig.length < 0.05) setErr("Little or no saving with the light option (it tidies the PDF structure and removes metadata). Try “Strong”, which turns each page into a compressed picture.");
        } else {
          // Strong: draw every page with the same PDF engine the Training Library uses, then rebuild the file from JPEG pictures.
          const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
          pdfjs.GlobalWorkerOptions.workerSrc = (await import("pdfjs-dist/legacy/build/pdf.worker.mjs?url")).default;
          const doc = await pdfjs.getDocument({ data: orig.slice() }).promise;
          if (doc.numPages > 100) throw new Error("Strong compression is limited to 100 pages. Split the file first.");
          const out = await PDFDocument.create();
          for (let n = 1; n <= doc.numPages; n++) {
            const page = await doc.getPage(n); const base = page.getViewport({ scale: 1 }); const vp = page.getViewport({ scale: Math.min(maxW, 3000) / base.width });
            const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height); const ctx = cv.getContext("2d"); if (!ctx) throw new Error("Your browser cannot draw PDF pages.");
            ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
            await page.render({ canvas: cv, canvasContext: ctx, viewport: vp }).promise;
            const blob: Blob = await new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("Page conversion failed."))), "image/jpeg", quality / 100));
            const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer())); const pg = out.addPage([base.width, base.height]); pg.drawImage(img, { x: 0, y: 0, width: base.width, height: base.height });
          }
          const bytes = await out.save({ useObjectStreams: true });
          const smaller = bytes.length < orig.length;
          setMade([{ name: f.name.replace(/\.pdf$/i, "") + "-compressed.pdf", bytes: smaller ? bytes : orig, note: smaller ? `${humanSize(orig.length)} → ${humanSize(bytes.length)} (${Math.round(((orig.length - bytes.length) / orig.length) * 100)}% smaller; text is no longer selectable)` : "the result was not smaller, original kept" }]);
          if (!smaller) setErr("Strong compression did not make this file smaller. Lower the quality or width and try again.");
        }
      } else {
        if (!files.length) throw new Error("Choose at least one image.");
        const out = await PDFDocument.create();
        for (const f of files) {
          if (f.size > PDF_MAX) throw new Error(`${f.name} is larger than 25 MB.`);
          const bmp = await createImageBitmap(f); const scale = Math.min(1, maxW / bmp.width); const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
          const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const ctx = cv.getContext("2d"); if (!ctx) throw new Error("Your browser cannot process images.");
          ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);
          const blob: Blob = await new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("Image conversion failed."))), "image/jpeg", quality / 100));
          const img = await out.embedJpg(new Uint8Array(await blob.arrayBuffer())); const page = out.addPage([w, h]); page.drawImage(img, { x: 0, y: 0, width: w, height: h });
        }
        setMade([{ name: "images.pdf", bytes: await out.save(), note: `${files.length} image(s), JPEG quality ${quality}%` }]);
      }
    } catch (e) { setErr((x) => x ?? errText(e)); } finally { setBusy(false); }
  };
  const modes = [["merge", "Merge"], ["split", "Split / extract"], ["compress", "Compress"], ["image", "Images to PDF"]] as const;
  return (
    <div className="space-y-4">
      <Note tone="green">Private by design: files are processed inside your browser and are never uploaded, stored or shared.</Note>
      <div className="flex flex-wrap gap-2">{modes.map(([k, l]) => <button key={k} type="button" className={mode === k ? primary : btn} onClick={() => { setMode(k); setFiles([]); setMade([]); setErr(null); }}>{l}</button>)}</div>
      <Panel2>
        <Label text={mode === "image" ? "JPG / PNG images (up to 20, 25 MB each)" : mode === "merge" ? "PDF files in the order to join (up to 20, 25 MB each)" : "A PDF file (up to 25 MB)"}><input key={`${mode}-${files.length}`} type="file" multiple={mode === "merge" || mode === "image"} accept={mode === "image" ? "image/jpeg,image/png" : "application/pdf,.pdf"} className={field} onChange={(e) => pick(e.target.files)} /></Label>
        {files.length > 0 && <ol className="space-y-1 text-xs">{files.map((f, i) => <li key={`${f.name}${i}`} className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1"><span className="truncate">{i + 1}. {f.name} <span className="text-muted-foreground">({humanSize(f.size)})</span></span>{(mode === "merge" || mode === "image") && <span className="flex gap-1"><button type="button" className={btn} aria-label={`Move ${f.name} up`} onClick={() => move(i, -1)}>↑</button><button type="button" className={btn} aria-label={`Move ${f.name} down`} onClick={() => move(i, 1)}>↓</button><button type="button" className={btn} aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}>✕</button></span>}</li>)}</ol>}
        {mode === "split" && <Grid><Label text="Pages to keep" hint="Example: 1-3, 5, 8-"><input className={mono} value={spec} onChange={(e) => setSpec(e.target.value)} disabled={Number(every) > 0} /></Label><Label text="…or split into files of N pages (0 = use the pages box)"><input className={mono} inputMode="numeric" value={every} onChange={(e) => setEvery(e.target.value)} /></Label></Grid>}
        {mode === "compress" && <div className="flex flex-wrap gap-2"><button type="button" className={!strong ? primary : btn} onClick={() => setStrong(false)}>Light (keeps text)</button><button type="button" className={strong ? primary : btn} onClick={() => setStrong(true)}>Strong (pages become pictures)</button></div>}
        {(mode === "image" || (mode === "compress" && strong)) && <Grid><Label text={`JPEG quality: ${quality}%`}><input type="range" min={30} max={95} value={quality} onChange={(e) => setQuality(Number(e.target.value))} className="w-full" /></Label><Label text="Largest width in pixels"><input className={mono} inputMode="numeric" value={maxW} onChange={(e) => setMaxW(Math.min(Math.max(Number(e.target.value) || 1600, 400), 4000))} /></Label></Grid>}
        <button type="button" className={primary} disabled={busy || !files.length} onClick={() => void run()}>{busy ? "Working…" : "Create PDF"}</button>
      </Panel2>
      {err && <Note tone={made.length ? "amber" : "red"}>{err}</Note>}
      <Outputs list={made} />
    </div>
  );
}

/* ------------------------------ spreadsheet preview & export ------------------------------ */
type Sheet = { name: string; totalRows: number; rows: string[][] };
export function SheetTool() {
  const [sheets, setSheets] = useState<Sheet[]>([]); const [idx, setIdx] = useState(0); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [fileName, setFileName] = useState("");
  const [note, setNote] = useState("");
  const open = async (f: File | undefined) => {
    setErr(null); setSheets([]); setIdx(0); if (!f) return;
    if (!/\.(xlsx|csv)$/i.test(f.name)) return setErr("Choose an .xlsx or .csv file.");
    if (f.size > 8 * 1024 * 1024) return setErr("That file is over 8 MB. Open it in a spreadsheet program instead.");
    setBusy(true); setFileName(f.name);
    try {
      if (/\.csv$/i.test(f.name)) { const p = parseCsv(await f.text(), undefined, 2000); setSheets([{ name: "CSV", totalRows: p.rows.length, rows: p.rows.slice(0, 200).map((r) => r.slice(0, 30)) }]); setNote("Read in your browser; nothing was uploaded."); }
      else {
        const bytes = new Uint8Array(await f.arrayBuffer()); let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const r = await apiFetch<{ sheets: Sheet[]; note: string }>("/my/utility/sheet-preview", { method: "POST", body: JSON.stringify({ filename: f.name, dataBase64: btoa(bin) }) });
        setSheets(r.sheets); setNote(r.note);
      }
    } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const cur = sheets[idx];
  return (
    <Panel2 title="CSV / Excel preview">
      <Label text="Open a .csv or .xlsx file" hint="An Excel file is read by the server in memory only (not saved). It is limited to 8 MB; the first 5 sheets, 200 rows and 30 columns are shown."><input type="file" accept=".csv,.xlsx" className={field} onChange={(e) => void open(e.target.files?.[0])} /></Label>
      {busy && <p className="text-xs text-muted-foreground">Reading…</p>}<ErrorLine text={err} />
      {sheets.length > 1 && <div className="flex flex-wrap gap-2">{sheets.map((s, i) => <button key={s.name} type="button" className={i === idx ? primary : btn} onClick={() => setIdx(i)}>{s.name}</button>)}</div>}
      {cur && (<>
        <p className="text-xs text-muted-foreground">{fileName} · {cur.totalRows.toLocaleString()} rows{cur.totalRows > cur.rows.length ? ` (showing ${cur.rows.length})` : ""}</p>
        <div className="max-h-96 overflow-auto rounded-lg border border-border"><table className="w-full text-left text-xs"><tbody>{cur.rows.map((r, i) => <tr key={i} className={`border-t border-border/60 ${i === 0 ? "bg-muted font-bold" : ""}`}>{r.map((c, j) => <td key={j} className="whitespace-nowrap p-2">{c}</td>)}</tr>)}</tbody></table></div>
        <div className="flex flex-wrap items-center gap-2"><button type="button" className={btn} onClick={() => saveText(`${fileName.replace(/\.[^.]+$/, "")}-${cur.name}.csv`, toSafeCsv(cur.rows), "text/csv")}><Download size={13} />Export shown rows as safe CSV</button><span className="text-[11px] text-muted-foreground">Cells that start with = + - @ are neutralised so they cannot run as formulas when opened in Excel.</span></div>
        <p className="text-[11px] text-muted-foreground">{note}</p>
      </>)}
    </Panel2>
  );
}
