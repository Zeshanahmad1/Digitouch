// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Plus, RefreshCw, ShieldAlert, Trash2, X } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { onLive } from "@/lib/live-events";
import { CopyButton } from "@/components/toolbar-bits";

import { StatMetric, StatusTag, type Tone } from "@/design-system/primitives";

const STATUS = {
  up: { label: "Online", color: "#16a34a", tone: "success" as Tone },
  degraded: { label: "Degraded", color: "#d97706", tone: "warning" as Tone },
  down: { label: "Offline", color: "#dc2626", tone: "destructive" as Tone },
  unknown: { label: "Not checked yet", color: "#64748b", tone: "neutral" as Tone },
};
const SEV: Record<string, string> = { P1: "#dc2626", P2: "#d97706", P3: "#2563eb", P4: "#64748b" };
const SEV_TONE: Record<string, Tone> = { P1: "destructive", P2: "warning", P3: "primary", P4: "neutral" };

function Pill({ tone, color, children }: { tone?: Tone; color?: string; children: any }) {
  const resolved: Tone = tone ?? (color === "#dc2626" ? "destructive" : color === "#d97706" ? "warning" : color === "#16a34a" ? "success" : color === "#2563eb" ? "primary" : "neutral");
  return <StatusTag tone={resolved} dot>{children}</StatusTag>;
}
const when = (iso?: string | null) => {
  if (!iso) return "—";
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleString();
};

/* Simplified land outlines in [longitude, latitude]. A stylised backdrop only: nodes are placed from their real coordinates. */
const LAND: number[][][] = [
  [[-168,66],[-162,70],[-156,71],[-141,70],[-128,70],[-115,68],[-95,72],[-85,70],[-80,63],[-94,59],[-93,52],[-82,52],[-79,57],[-77,62],[-70,60],[-62,58],[-56,52],[-60,47],[-66,45],[-70,42],[-75,38],[-76,35],[-81,31],[-80,26],[-82,25],[-84,30],[-90,30],[-94,29],[-97,26],[-98,22],[-95,18],[-91,19],[-88,21],[-87,16],[-84,15],[-83,10],[-80,8],[-77,8],[-80,7],[-86,11],[-92,14],[-98,16],[-105,20],[-109,25],[-113,31],[-115,30],[-110,23],[-117,32],[-121,35],[-124,40],[-124,47],[-128,51],[-134,58],[-141,60],[-150,60],[-158,57],[-165,55],[-158,59],[-165,62]],
  [[-73,78],[-60,82],[-30,83],[-20,80],[-20,72],[-30,68],[-42,60],[-50,62],[-55,70],[-68,76]],
  [[-77,8],[-72,12],[-62,10],[-52,5],[-50,0],[-44,-2],[-35,-5],[-35,-9],[-39,-15],[-41,-22],[-48,-26],[-53,-34],[-58,-38],[-62,-40],[-65,-45],[-68,-50],[-69,-54],[-72,-52],[-74,-46],[-73,-38],[-71,-30],[-70,-18],[-76,-14],[-81,-5],[-80,0],[-78,3]],
  [[-9,37],[-9,43],[-2,43.5],[-1,46],[-4,48],[2,51],[5,53],[8,54],[9,57],[11,56],[12,54],[20,55],[22,58],[29,60],[22,60],[22,65],[25,66],[18,63],[17,60],[13,56],[11,59],[5,59],[5,62],[14,67],[22,70],[30,70],[40,67],[44,68],[60,69],[70,73],[80,73],[100,77],[112,74],[130,71],[142,72],[160,70],[170,69],[180,68],[180,65],[170,60],[163,58],[156,51],[156,57],[142,59],[137,54],[141,48],[132,43],[129,41],[127,38],[126,35],[122,40],[118,38],[122,37],[120,33],[122,30],[120,25],[113,22],[108,21],[106,18],[109,12],[105,9],[101,13],[100,8],[103,1],[98,8],[98,16],[94,17],[92,22],[88,22],[80,15],[78,8],[73,17],[72,21],[67,24],[62,25],[57,26],[56,27],[50,30],[48,29],[51,25],[56,25],[59,22],[52,16],[43,13],[39,21],[35,28],[34,31],[36,36],[30,36],[26,38],[29,41],[23,40],[22,37],[19,41],[14,45],[18,40],[16,38],[12,42],[8,44],[3,43],[0,39],[-2,37],[-6,36]],
  [[-6,36],[10,37],[11,33],[20,31],[25,32],[32,31],[34,28],[37,21],[43,12],[51,12],[48,5],[41,-2],[40,-10],[40,-15],[35,-24],[32,-29],[27,-34],[20,-35],[18,-32],[14,-23],[12,-14],[13,-6],[9,-1],[9,4],[5,6],[-2,5],[-8,4],[-13,8],[-17,14],[-17,21],[-13,28],[-9,32]],
  [[114,-22],[122,-18],[130,-12],[136,-12],[137,-16],[142,-11],[146,-19],[153,-26],[151,-34],[146,-39],[140,-38],[135,-35],[130,-32],[124,-34],[115,-34],[114,-26]],
  [[-5,50],[1,51],[2,53],[-2,56],[-3,58.5],[-6,58],[-5,55],[-3,54],[-5,52]],
  [[-10,52],[-6,52],[-6,55],[-9,54]],
  [[130,32],[135,34],[140,36],[142,40],[141,43],[145,44],[140,41],[137,37],[132,35]],
  [[95,5],[106,-6],[103,-5],[98,1]],
  [[109,2],[117,7],[119,1],[116,-4],[110,-3]],
  [[44,-25],[49,-15],[50,-13],[44,-16]],
  [[172,-35],[178,-38],[175,-41],[172,-41]],
  [[-24,64],[-14,66],[-14,64],[-20,63]],
];
const mapX = (lng: number) => lng + 180;
const mapY = (lat: number) => 80 - lat;
const LAND_POINTS = LAND.map((poly) => poly.map(([lo, la]) => `${mapX(lo)},${mapY(la)}`).join(" "));

function WorldMap({ nodes, selectedId, onSelect }: { nodes: any[]; selectedId: number | null; onSelect: (id: number) => void }) {
  return (
    <svg viewBox="0 0 360 140" role="img" aria-label="Map of gateway nodes" style={{ width: "100%", height: "auto", display: "block", borderRadius: 10, background: "hsl(var(--muted) / 0.35)" }}>
      {[-60, -30, 0, 30, 60].map((la) => <line key={`la${la}`} x1="0" x2="360" y1={mapY(la)} y2={mapY(la)} stroke="hsl(var(--border))" strokeWidth="0.3" strokeDasharray="1.5 2" />)}
      {[-150, -120, -90, -60, -30, 0, 30, 60, 90, 120, 150].map((lo) => <line key={`lo${lo}`} y1="0" y2="140" x1={mapX(lo)} x2={mapX(lo)} stroke="hsl(var(--border))" strokeWidth="0.3" strokeDasharray="1.5 2" />)}
      {LAND_POINTS.map((p, i) => <polygon key={i} points={p} fill="hsl(var(--muted-foreground) / 0.22)" stroke="hsl(var(--muted-foreground) / 0.45)" strokeWidth="0.3" strokeLinejoin="round" />)}
      {nodes.filter((n) => Number.isFinite(n.lat) && Number.isFinite(n.lng)).map((n) => {
        const st = STATUS[n.status] ?? STATUS.unknown;
        const cx = mapX(n.lng), cy = mapY(n.lat);
        return (
          <g key={n.id} style={{ cursor: "pointer" }} role="button" tabIndex={0} aria-label={`${n.name}: ${st.label}`} onClick={() => onSelect(n.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onSelect(n.id); }}>
            {n.status === "down" && <circle cx={cx} cy={cy} r="2.2" fill="none" stroke={st.color} strokeWidth="0.6"><animate attributeName="r" values="2.2;8" dur="1.6s" repeatCount="indefinite" /><animate attributeName="opacity" values="0.9;0" dur="1.6s" repeatCount="indefinite" /></circle>}
            {selectedId === n.id && <circle cx={cx} cy={cy} r="4" fill="none" stroke="hsl(var(--foreground))" strokeWidth="0.5" />}
            <circle cx={cx} cy={cy} r="2.2" fill={st.color} stroke="#fff" strokeWidth="0.5" />
            <text x={cx + 3.4} y={cy + 1.1} fontSize="3.3" fill="hsl(var(--foreground))" style={{ paintOrder: "stroke", stroke: "hsl(var(--background))", strokeWidth: 1.2 }}>{n.city || n.name}</text>
            <title>{`${n.name} · ${st.label}${n.latencyMs != null ? ` · ${n.latencyMs} ms` : ""}`}</title>
          </g>
        );
      })}
    </svg>
  );
}

const blankNode = { name: "", city: "", country: "", lat: "", lng: "", probe: "tcp", host: "", port: 443, path: "/", degradedMs: 400, heartbeatSec: 60, allowPrivate: false, publicStatus: false, notes: "" };

function NodeForm({ initial, onDone }: { initial?: any; onDone: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ ...blankNode, ...(initial ?? {}) });
  const set = (k: string) => (e: any) => setV((x: any) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const save = useMutation({
    mutationFn: () => {
      const body = { ...v, lat: Number(v.lat), lng: Number(v.lng), port: Number(v.port), degradedMs: Number(v.degradedMs), heartbeatSec: Number(v.heartbeatSec) };
      return apiFetch(initial?.id ? `/network/nodes/${initial.id}` : "/network/nodes", { method: initial?.id ? "PATCH" : "POST", body: JSON.stringify(body) });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["network-overview"] }); onDone(); },
  });
  return (
    <div className="tk-card tk-detail">
      <p className="tk-ref">{initial?.id ? "Edit gateway node" : "New gateway node"}</p>
      <div className="tk-props">
        <label>Name<input className="tk-input" value={v.name} onChange={set("name")} placeholder="London gateway" maxLength={80} /></label>
        <label>City<input className="tk-input" value={v.city} onChange={set("city")} placeholder="London" maxLength={80} /></label>
        <label>Country<input className="tk-input" value={v.country} onChange={set("country")} placeholder="United Kingdom" maxLength={80} /></label>
        <label>Latitude<input className="tk-input" inputMode="decimal" value={v.lat} onChange={set("lat")} placeholder="51.5074" /></label>
        <label>Longitude<input className="tk-input" inputMode="decimal" value={v.lng} onChange={set("lng")} placeholder="-0.1278" /></label>
        <label>How it is checked
          <select className="tk-input" value={v.probe} onChange={set("probe")}>
            <option value="tcp">TCP connect (server checks host:port)</option>
            <option value="https">HTTPS request (server checks a URL)</option>
            <option value="heartbeat">Heartbeat (the node reports itself)</option>
          </select>
        </label>
        {v.probe !== "heartbeat" && <label>Host or IP<input className="tk-input" value={v.host} onChange={set("host")} placeholder="gw-lon.example.com" /></label>}
        {v.probe !== "heartbeat" && <label>Port<input className="tk-input" inputMode="numeric" value={v.port} onChange={set("port")} /></label>}
        {v.probe === "https" && <label>Path<input className="tk-input" value={v.path} onChange={set("path")} placeholder="/health" /></label>}
        {v.probe === "heartbeat" && <label>Heartbeat every (seconds)<input className="tk-input" inputMode="numeric" value={v.heartbeatSec} onChange={set("heartbeatSec")} /></label>}
        <label>Slow above (ms)<input className="tk-input" inputMode="numeric" value={v.degradedMs} onChange={set("degradedMs")} /></label>
      </div>
      {v.probe !== "heartbeat" && <label className="tk-muted" style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={!!v.allowPrivate} onChange={set("allowPrivate")} /> This address is private / internal (allow the check)</label>}
      <label className="tk-muted" style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={!!v.publicStatus} onChange={set("publicStatus")} /> Show this node on the public status page (name, place and state only)</label>
      <label className="tk-block">Notes<textarea className="tk-input" rows={2} maxLength={500} value={v.notes} onChange={set("notes")} /></label>
      {save.isError && <p className="tk-error">{(save.error as Error).message}</p>}
      <div className="tk-actions">
        <button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending || !v.name.trim()} onClick={() => save.mutate()}>{save.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save</button>
        <button type="button" className="tk-btn tk-btn-ghost" onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}

function NodeDetail({ id, cloud, canCheck, onClose, onEdit }: { id: number; cloud: boolean; canCheck: boolean; onClose: () => void; onEdit: (n: any) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["network-node", id], queryFn: () => apiFetch<any>(`/network/nodes/${id}`), refetchInterval: 20000 });
  const [confirm, setConfirm] = useState(false);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["network-node", id] }); void qc.invalidateQueries({ queryKey: ["network-overview"] }); };
  const check = useMutation({ mutationFn: () => apiFetch(`/network/nodes/${id}/check`, { method: "POST" }), onSuccess: refresh });
  const del = useMutation({ mutationFn: () => apiFetch(`/network/nodes/${id}`, { method: "DELETE" }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["network-overview"] }); onClose(); } });
  if (q.isLoading) return <div className="tk-card tk-center"><Loader2 className="animate-spin" size={18} /></div>;
  if (q.isError || !q.data) return <div className="tk-card"><p className="tk-error">Could not load this node.</p></div>;
  const { node: n, history, alarms, findings } = q.data;
  const st = STATUS[n.status] ?? STATUS.unknown;
  return (
    <div className="tk-card tk-detail">
      <div className="tk-detail-head">
        <div>
          <p className="tk-ref">{[n.city, n.country].filter(Boolean).join(", ") || "Gateway node"}</p>
          <h2>{n.name}</h2>
          <p className="tk-muted"><Pill color={st.color}>{st.label}</Pill> {n.latencyMs != null ? ` ${n.latencyMs} ms` : ""}{n.avgLatencyMs != null ? ` · avg ${n.avgLatencyMs} ms` : ""} · checked {when(n.lastCheckAt)}</p>
          {n.lastError && n.status !== "up" && <p className="tk-error">{n.lastError}</p>}
        </div>
        <button type="button" className="tk-icon-btn" aria-label="Close" onClick={onClose}><X size={16} /></button>
      </div>
      <div className="tk-actions">
        {canCheck && n.probe !== "heartbeat" && <button type="button" className="tk-btn tk-btn-ghost" disabled={check.isPending} onClick={() => check.mutate()}>{check.isPending ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Check now</button>}
        {cloud && <button type="button" className="tk-btn tk-btn-ghost" onClick={() => onEdit(n)}>Edit</button>}
        {cloud && !confirm && <button type="button" className="tk-btn tk-btn-danger" onClick={() => setConfirm(true)}><Trash2 size={14} /> Delete</button>}
        {cloud && confirm && <><span className="tk-muted">Delete this node and its history?</span><button type="button" className="tk-btn tk-btn-danger" disabled={del.isPending} onClick={() => del.mutate()}>Yes, delete</button><button type="button" className="tk-btn tk-btn-ghost" onClick={() => setConfirm(false)}>Cancel</button></>}
      </div>
      {check.isError && <p className="tk-error">{(check.error as Error).message}</p>}
      <h3 style={{ margin: "14px 0 6px", fontSize: 14 }}>Status history</h3>
      {!history.length ? <p className="tk-muted">No status change yet.</p> : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
          {history.map((h: any, i: number) => <li key={i}><span className="tk-muted">{when(h.at)}</span> · {STATUS[h.from]?.label ?? h.from} → <strong>{STATUS[h.to]?.label ?? h.to}</strong>{h.error ? <span className="tk-muted"> · {h.error}</span> : null}</li>)}
        </ul>
      )}
      <h3 style={{ margin: "14px 0 6px", fontSize: 14 }}>Linked alarms</h3>
      {!alarms.length ? <p className="tk-muted">None for this node.</p> : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
          {alarms.map((a: any) => <li key={a.id}><Pill color={SEV[a.severity] ?? "#64748b"}>{a.severity}</Pill> {a.summary} <span className="tk-muted">· {a.status}{a.ticketReference ? ` · ticket ${a.ticketReference}` : ""}</span></li>)}
        </ul>
      )}
      <h3 style={{ margin: "14px 0 6px", fontSize: 14 }}>Linked log findings</h3>
      {!findings.length ? <p className="tk-muted">None for this node.</p> : (
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
          {findings.map((f: any, i: number) => <li key={i}><Pill color={SEV[f.severity] ?? "#64748b"}>{f.severity}</Pill> {f.title} <span className="tk-muted">· {when(f.at)}</span></li>)}
        </ul>
      )}
    </div>
  );
}

function RoutesTab({ routes, cloud }: { routes: any[]; cloud: boolean }) {
  const qc = useQueryClient();
  const [accept, setAccept] = useState<Record<number, boolean>>({});
  const rel = useMutation({
    mutationFn: (r: any) => apiFetch(`/network/routes/${r.id}/release`, { method: "POST", body: JSON.stringify({ acceptNew: !!accept[r.id] }) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["network-overview"] }),
  });
  return (
    <div className="tk-card tk-table-wrap">
      <table className="tk-table">
        <thead><tr><th>Route</th><th>Prefix / origin</th><th>SMS per min</th><th>State</th>{cloud && <th />}</tr></thead>
        <tbody>
          {!routes.length && <tr><td colSpan={cloud ? 5 : 4} className="tk-muted tk-pad">No route samples received yet. See the Setup tab to send them.</td></tr>}
          {routes.map((r) => (
            <tr key={r.route}>
              <td><strong className="tk-cell-subject">{r.route}</strong><small className="tk-sub-line">seen {when(r.lastSeenAt)}</small></td>
              <td>{r.prefix || "—"}<small className="tk-sub-line">{r.originAsn || "—"}</small></td>
              <td>{r.lastSmsPerMin}<small className="tk-sub-line">normal ~{r.baselineSmsPerMin} ({r.baselineSamples} samples)</small></td>
              <td>
                {r.quarantined ? <Pill color="#dc2626">Isolated</Pill> : <Pill color="#16a34a">Normal</Pill>}
                {r.quarantined && <small className="tk-sub-line">{r.reason}{r.mitigation ? ` · ${r.mitigation.status === "hook_ok" ? "your automation was told" : r.mitigation.status === "hook_failed" ? `automation failed: ${r.mitigation.error}` : "recorded in the NOC only (no automation connected)"}` : ""}</small>}
              </td>
              {cloud && <td>{r.quarantined && (
                <div style={{ display: "grid", gap: 4 }}>
                  <label className="tk-muted" style={{ fontSize: 11 }}><input type="checkbox" checked={!!accept[r.id]} onChange={(e) => setAccept((a) => ({ ...a, [r.id]: e.target.checked }))} /> the new prefix / origin is correct</label>
                  <button type="button" className="tk-btn tk-btn-ghost" disabled={rel.isPending} onClick={() => rel.mutate(r)}>Release route</button>
                </div>
              )}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {rel.isError && <p className="tk-error tk-pad">{(rel.error as Error).message}</p>}
    </div>
  );
}

function FindingsTab({ findings }: { findings: any[] }) {
  return (
    <div className="tk-card tk-table-wrap">
      <table className="tk-table">
        <thead><tr><th>When</th><th>Severity</th><th>Source</th><th>Finding</th></tr></thead>
        <tbody>
          {!findings.length && <tr><td colSpan={4} className="tk-muted tk-pad">Nothing found yet. Syslog / SNMP findings and route alerts appear here.</td></tr>}
          {findings.map((f) => (
            <tr key={f.id}>
              <td>{when(f.at)}</td>
              <td><Pill color={SEV[f.severity] ?? "#64748b"}>{f.severity}</Pill></td>
              <td>{f.kind === "route" ? "Route guard" : "Syslog / SNMP"}<small className="tk-sub-line">{f.host}</small></td>
              <td>{f.title}{f.predictive ? <small className="tk-sub-line">predictive: raised before a customer complaint</small> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BlocksTab({ blocks, settings }: { blocks: any[]; settings: any }) {
  const qc = useQueryClient();
  const [ip, setIp] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [reason, setReason] = useState("");
  const refresh = () => void qc.invalidateQueries({ queryKey: ["network-overview"] });
  const add = useMutation({ mutationFn: () => apiFetch("/network/ip-blocks", { method: "POST", body: JSON.stringify({ ip, minutes: Number(minutes), reason }) }), onSuccess: () => { setIp(""); setReason(""); refresh(); } });
  const del = useMutation({ mutationFn: (addr: string) => apiFetch(`/network/ip-blocks/${encodeURIComponent(addr)}`, { method: "DELETE" }), onSuccess: refresh });
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail">
        <p className="tk-muted">Addresses are blocked automatically after repeated abuse (too many sign-in or sign-up attempts, flooding the public forms, wrong ingest tokens) and released by themselves: 15 minutes, then 1 hour, 24 hours and 7 days for repeat offenders. Private addresses, the allow-list and addresses used by 3 or more signed-in people are never blocked automatically.</p>
        <p className="tk-muted">The server sees you as <strong>{settings?.yourAddress || "unknown"}</strong>{settings?.forwardedFor ? ` (X-Forwarded-For: ${settings.forwardedFor})` : ""}. If that is not your real public address, set TRUSTED_PROXY_HOPS. {settings?.blocklistEnabled === false ? "The blocklist is switched OFF (IP_BLOCKLIST_DISABLED=1)." : ""}</p>
        <div className="tk-filters">
          <input className="tk-input" style={{ maxWidth: 220 }} placeholder="IP address to block" value={ip} onChange={(e) => setIp(e.target.value)} aria-label="IP address to block" />
          <input className="tk-input" style={{ maxWidth: 110 }} inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-label="Minutes" />
          <input className="tk-input" style={{ maxWidth: 260 }} placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason" />
          <button type="button" className="tk-btn tk-btn-primary" disabled={!ip.trim() || add.isPending} onClick={() => add.mutate()}><Plus size={14} /> Block for {minutes} min</button>
        </div>
        {add.isError && <p className="tk-error">{(add.error as Error).message}</p>}
      </div>
      <div className="tk-card tk-table-wrap">
        <table className="tk-table">
          <thead><tr><th>Address</th><th>Reason</th><th>Until</th><th /></tr></thead>
          <tbody>
            {!blocks.length && <tr><td colSpan={4} className="tk-muted tk-pad">No address is blocked right now.</td></tr>}
            {blocks.map((b) => (
              <tr key={b.ip}>
                <td><strong>{b.ip}</strong>{b.manual ? <small className="tk-sub-line">manual</small> : <small className="tk-sub-line">automatic · offence {b.offences}</small>}</td>
                <td>{b.reason}</td>
                <td>{new Date(b.until).toLocaleString()}</td>
                <td><button type="button" className="tk-btn tk-btn-ghost" disabled={del.isPending} onClick={() => del.mutate(b.ip)}>Release</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SetupTab({ settings }: { settings: any }) {
  const base = typeof window !== "undefined" ? window.location.origin : "";
  const hdr = `-H "Authorization: Bearer $NMS_WEBHOOK_SECRET" -H "Content-Type: application/json"`;
  const samples = `curl -X POST "${base}/api/v1/network/route-samples" ${hdr} -d '{"samples":[{"route":"LON-gw1 to Vodafone UK","prefix":"198.51.100.0/24","originAsn":"AS64500","smsPerMin":120,"latencyMs":42}]}'`;
  const syslog = `curl -X POST "${base}/api/v1/network/syslog" ${hdr} -d '{"host":"core-rtr1","lines":["%ENVMON-3-TEMP_WARN: Chassis temperature 71C exceeds warning threshold","%LINK-3-UPDOWN: Interface GigabitEthernet0/1, changed state to down"]}'`;
  const beat = `curl -X POST "${base}/api/v1/network/nodes/NODE_ID/heartbeat" ${hdr} -d '{"latencyMs":35}'`;
  const row = (ok: boolean, text: string) => <li style={{ color: ok ? "#16a34a" : "#d97706" }}>{ok ? "✓" : "!"} {text}</li>;
  return (
    <div style={{ display: "grid", gap: 12 }}>
      <div className="tk-card tk-detail">
        <p className="tk-ref">Status of this setup</p>
        <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
          {row(settings.ingestConfigured, settings.ingestConfigured ? "Ingest token (NMS_WEBHOOK_SECRET) is set." : "NMS_WEBHOOK_SECRET is not set (16+ characters). Route samples, syslog and heartbeats are refused until it is.")}
          {row(settings.probeIntervalSec !== 0, settings.probeIntervalSec === 0 ? "Gateway node checks are off (NODE_PROBE_INTERVAL_SEC=0)." : `Gateway nodes are checked every ${Math.max(15, settings.probeIntervalSec)} seconds.`)}
          {row(settings.autoIsolate, settings.autoIsolate ? "Route isolation is ON for P1 findings (prefix change, origin change, very large surge)." : "Route isolation is OFF (ROUTE_GUARD_AUTO_ISOLATE=off): alerts only.")}
          {row(settings.mitigationHook, settings.mitigationHook ? "Your automation is called when a route is isolated (ROUTE_MITIGATION_WEBHOOK_URL)." : "No automation is connected: an isolated route is recorded in the NOC and alerted, but nothing is changed on the switch. Set ROUTE_MITIGATION_WEBHOOK_URL to connect your own script or API.")}
        </ul>
        <p className="tk-muted" style={{ marginTop: 8 }}>Spike rule: a route needs {settings.guard.minSamples} normal samples first; then {settings.guard.spikeFactor}x its normal traffic (and at least {settings.guard.spikeFloor} SMS/min) raises a P2 alert, {settings.guard.hardSpikeFactor}x raises P1 and isolates the route.</p>
      </div>
      {[["Route samples (SMS traffic, prefix, origin AS)", samples], ["Syslog lines and SNMP traps", syslog], ["Node heartbeat (for nodes set to Heartbeat)", beat]].map(([title, cmd]) => (
        <div key={title} className="tk-card tk-detail">
          <p className="tk-ref">{title}</p>
          <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-all", fontSize: 12, margin: "6px 0" }}>{cmd}</pre>
          <CopyButton text={cmd} label="Copy command" className="tk-btn tk-btn-ghost" />
        </div>
      ))}
      <div className="tk-card tk-detail">
        <p className="tk-muted">Syslog cannot arrive by UDP 514 at a hosted web app, so point a forwarder (rsyslog omhttp, syslog-ng http(), Fluent Bit) or a small script at the HTTPS endpoint above. SNMP traps go through snmptrapd or a similar receiver that forwards them as text. Every endpoint needs the ingest token and is rate-limited; repeated wrong tokens block the caller's address.</p>
      </div>
    </div>
  );
}

export default function NetworkGuard() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["network-overview"], queryFn: () => apiFetch<any>("/network/overview"), refetchInterval: 15000 });
  const [selected, setSelected] = useState<number | null>(null);
  const [form, setForm] = useState<any>(null);
  const [tab, setTab] = useState("routes");
  useEffect(() => onLive("nodes-changed", () => { void qc.invalidateQueries({ queryKey: ["network-overview"] }); void qc.invalidateQueries({ queryKey: ["network-node"] }); }), [qc]);
  if (q.isLoading) return <div className="tk-page"><div className="tk-card tk-center"><Loader2 className="animate-spin" size={18} /></div></div>;
  if (q.isError || !q.data) return <div className="tk-page"><div className="tk-card"><p className="tk-error">{(q.error as Error)?.message || "Could not load Network Guard."}</p></div></div>;
  const { nodes, routes, findings, blocks, settings } = q.data;
  const cloud = !!settings;
  const count = (s: string) => nodes.filter((n: any) => n.status === s).length;
  const isolated = routes.filter((r: any) => r.quarantined).length;
  const tabs = [["routes", `Routes (${routes.length})`], ["findings", `Findings (${findings.length})`], ...(cloud ? [["blocks", `Blocked IPs (${blocks.length})`], ["setup", "Setup"]] : [])];
  return (
    <div className="tk-page space-y-4">
      <div className="tk-toolbar">
        <div>
          <h1 className="flex items-center gap-2"><ShieldAlert size={20} className="text-primary shrink-0" /> Network Guard</h1>
          <p className="tk-muted">Gateway node health, route-leak and SMS-spam protection, syslog and SNMP findings, and abusive addresses.</p>
        </div>
        {cloud && <button type="button" className="tk-btn tk-btn-primary" onClick={() => setForm({})}><Plus size={14} /> New gateway node</button>}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatMetric label="Nodes online" value={count("up")} tone="success" />
        <StatMetric label="Degraded" value={count("degraded")} tone={count("degraded") > 0 ? "warning" : "neutral"} />
        <StatMetric label="Offline" value={count("down")} tone={count("down") > 0 ? "destructive" : "neutral"} />
        <StatMetric label="Isolated routes" value={isolated} tone={isolated > 0 ? "destructive" : "neutral"} />
        {cloud && <StatMetric label="Blocked IPs" value={blocks.length} />}
      </div>
      {form && <NodeForm initial={form.id ? form : undefined} onDone={() => setForm(null)} />}
      <div className="tk-layout tk-layout-desk">
        <div className="tk-col tk-col-table">
          <div className="tk-card p-2.5">
            <WorldMap nodes={nodes} selectedId={selected} onSelect={setSelected} />
            <div className="tk-muted mt-2 flex flex-wrap gap-3 text-xs">
              {Object.entries(STATUS).map(([k, s]) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <StatusTag tone={s.tone} dot>{s.label}</StatusTag>
                </span>
              ))}
            </div>
          </div>
          <div className="tk-card tk-table-wrap mt-3">
            <table className="tk-table tabular-nums">
              <thead><tr><th>Node</th><th>Status</th><th>Latency</th><th>Checked</th></tr></thead>
              <tbody>
                {!nodes.length && <tr><td colSpan={4} className="tk-muted tk-pad">{cloud ? "No gateway nodes yet. Use New gateway node to add London, Dubai, New York ..." : "No gateway nodes have been added yet."}</td></tr>}
                {nodes.map((n: any) => {
                  const st = STATUS[n.status] ?? STATUS.unknown;
                  return (
                    <tr key={n.id} className={selected === n.id ? "is-active" : ""} onClick={() => setSelected(n.id)}>
                      <td><strong className="tk-cell-subject">{n.name}</strong><small className="tk-sub-line">{[n.city, n.country].filter(Boolean).join(", ")}</small></td>
                      <td><Pill tone={st.tone} color={st.color}>{st.label}</Pill></td>
                      <td>{n.latencyMs != null ? `${n.latencyMs} ms` : "—"}</td>
                      <td>{when(n.lastCheckAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
        <div className="tk-col tk-col-wide">
          {selected && nodes.some((n: any) => n.id === selected)
            ? <NodeDetail key={selected} id={selected} cloud={cloud} canCheck={!!q.data.canCheck} onClose={() => setSelected(null)} onEdit={(n: any) => setForm(n)} />
            : <div className="tk-card tk-empty"><p>Select a node on the map or in the list to see its status history, linked alarms and log findings.</p></div>}
        </div>
      </div>
      <div className="tk-filters" style={{ marginTop: 12 }}>
        {tabs.map(([k, label]) => <button key={k} type="button" aria-pressed={tab === k} className={`tk-btn tk-btn-ghost ${tab === k ? "is-active" : ""}`} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {tab === "routes" && <RoutesTab routes={routes} cloud={cloud} />}
      {tab === "findings" && <FindingsTab findings={findings} />}
      {tab === "blocks" && cloud && <BlocksTab blocks={blocks} settings={settings} />}
      {tab === "setup" && cloud && <SetupTab settings={settings} />}
    </div>
  );
}
