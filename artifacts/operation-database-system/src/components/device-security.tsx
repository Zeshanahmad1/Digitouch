// @ts-nocheck -- loosely typed API payloads
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-fetch";
import { poll } from "@/lib/poll";

const card = "rounded-xl border border-border bg-card";
const btn = "rounded-md border border-border px-2 py-1 text-[11px] font-bold hover:bg-muted disabled:opacity-50";
const when = (v?: string) => (v ? new Date(v).toLocaleString() : "—");
const place = (d: any) => [d.city, d.country].filter(Boolean).join(", ") || "Unknown";

/** Employee view: only your own sign-in devices, read-only. */
export function MyDevices() {
  const q = useQuery({ queryKey: ["me-devices"], queryFn: () => apiFetch<any[]>("/me/devices"), retry: 1 });
  const rows = q.data ?? [];
  return (
    <section className={card} aria-label="My devices">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-extrabold">My devices <span className="ml-1 font-mono text-xs text-muted-foreground">{rows.length}</span></h2>
        <p className="text-[11px] text-muted-foreground">Where you have signed in from. This list is read-only and is managed by the Cloud Administrator.</p>
      </div>
      {q.isError ? <p className="px-4 py-4 text-xs text-muted-foreground">Could not load your devices.</p> : rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground">{q.isLoading ? "Loading…" : "No devices recorded yet."}</p>
      ) : (
        <ul className="divide-y divide-border">
          {rows.map((d: any) => (
            <li key={d.id} className="px-4 py-2.5 text-xs">
              <strong>{d.label || `${d.browser} on ${d.os}`}</strong>{d.current && <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-bold">this device</span>}
              <span className="block text-muted-foreground">{d.deviceType} · {d.browser} · {d.os} · IP {d.ip || "unknown"} · {place(d)}</span>
              <span className="block text-muted-foreground">First seen {when(d.firstSeenAt)} · Last sign-in {when(d.lastSeenAt)} · {d.signInCount} sign-in{d.signInCount === 1 ? "" : "s"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Cloud Administrator view: every device, editable label/notes, block IP / device, end session. */
export function DeviceAdmin() {
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState("");
  const q = useQuery({ queryKey: ["admin-devices"], queryFn: () => apiFetch<any>("/admin/devices"), refetchInterval: poll(15000) });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-devices"] });
  const run = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => { setMsg(""); void refresh(); },
    onError: (e: any) => setMsg(e?.message || "Action failed."),
  });
  const devices = (q.data?.devices ?? []).filter((d: any) => !search || [d.name, d.email, d.ip, d.label, d.city, d.country, d.browser, d.os].join(" ").toLowerCase().includes(search.toLowerCase()));
  const blocks = q.data?.blocks ?? [];
  const isBlocked = (type: string, value: string) => blocks.find((b: any) => b.type === type && b.value === value);

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div>
            <h2 className="text-sm font-extrabold">Devices &amp; access</h2>
            <p className="text-[11px] text-muted-foreground">Captured at every sign-in: IP, approximate location, browser, OS, device type and a device ID. Your current IP: {q.data?.yourIp || "…"}</p>
          </div>
          <input className="rounded-md border border-border bg-background px-2 py-1 text-xs" placeholder="Search name, email, IP…" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search devices" />
        </div>
        {msg && <p role="alert" className="px-4 pt-3 text-xs text-red-500">{msg}</p>}
        {q.isError ? <p className="px-4 py-6 text-xs text-muted-foreground">Could not load devices.</p> : devices.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted-foreground">{q.isLoading ? "Loading…" : "No devices recorded yet. They appear as people sign in."}</p>
        ) : (
          <ul className="divide-y divide-border">
            {devices.map((d: any) => <DeviceRow key={d.id} d={d} ipBlock={isBlocked("ip", d.ip)} devBlock={isBlocked("device", d.deviceId)} run={(fn) => run.mutate(fn)} busy={run.isPending} />)}
          </ul>
        )}
      </div>
      <div className={card}>
        <div className="border-b border-border px-4 py-3"><h3 className="text-sm font-extrabold">Active blocks <span className="ml-1 font-mono text-xs text-muted-foreground">{blocks.length}</span></h3></div>
        {blocks.length === 0 ? <p className="px-4 py-5 text-center text-xs text-muted-foreground">Nothing is blocked.</p> : (
          <ul className="divide-y divide-border">
            {blocks.map((b: any) => (
              <li key={b.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                <span className="min-w-0"><strong>{b.type === "ip" ? "IP" : "Device"} {b.value}</strong><span className="block truncate text-muted-foreground">{b.email || b.name || ""}{b.reason ? ` · ${b.reason}` : ""} · {when(b.createdAt)}</span></span>
                <button type="button" className={btn} disabled={run.isPending} onClick={() => run.mutate(() => apiFetch(`/admin/blocks/${b.id}`, { method: "DELETE" }))}>Unblock</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function DeviceRow({ d, ipBlock, devBlock, run, busy }: any) {
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(d.label || "");
  const [notes, setNotes] = useState(d.notes || "");
  const block = (type: string) => {
    const reason = window.prompt(`Reason for blocking this ${type === "ip" ? "IP address" : "device"} (optional):`, "");
    if (reason === null) return;
    run(() => apiFetch(`/admin/devices/${d.id}/block`, { method: "POST", body: JSON.stringify({ type, reason }) }));
  };
  return (
    <li className="px-4 py-3 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <strong>{d.name || d.email || "Unknown user"}</strong>{d.label && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold">{d.label}</span>}
          {(ipBlock || devBlock) && <span className="ml-2 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-bold text-red-500">{ipBlock && devBlock ? "IP + device blocked" : ipBlock ? "IP blocked" : "Device blocked"}</span>}
          <span className="block text-muted-foreground">{d.email} · {d.deviceType} · {d.browser} · {d.os}</span>
          <span className="block text-muted-foreground">IP {d.ip || "unknown"} · {place(d)} · Device ID {d.deviceId ? `${d.deviceId.slice(0, 8)}…` : "n/a"}</span>
          <span className="block text-muted-foreground">First seen {when(d.firstSeenAt)} · Last sign-in {when(d.lastSeenAt)} · {d.signInCount} sign-in{d.signInCount === 1 ? "" : "s"}</span>
          {d.notes && !editing && <span className="block">Note: {d.notes}</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={btn} onClick={() => setEditing((v) => !v)}>{editing ? "Cancel" : "Edit"}</button>
          <button type="button" className={btn} disabled={busy || ipBlock || !d.ip} onClick={() => block("ip")}>Block IP</button>
          <button type="button" className={btn} disabled={busy || devBlock || !d.deviceId} onClick={() => block("device")}>Block device</button>
          <button type="button" className={btn} disabled={busy || !d.sessionId} onClick={() => window.confirm("Sign this session out now?") && run(() => apiFetch(`/admin/devices/${d.id}/end-session`, { method: "POST", body: "{}" }))}>End session</button>
        </div>
      </div>
      {editing && (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input className="rounded-md border border-border bg-background px-2 py-1" placeholder="Label (e.g. Office PC)" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} />
          <input className="rounded-md border border-border bg-background px-2 py-1" placeholder="Notes" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          <button type="button" className={`${btn} sm:col-span-2 justify-self-start`} disabled={busy} onClick={() => { run(() => apiFetch(`/admin/devices/${d.id}`, { method: "PATCH", body: JSON.stringify({ label, notes }) })); setEditing(false); }}>Save</button>
        </div>
      )}
    </li>
  );
}
