import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { degrees, PDFDocument } from "pdf-lib";
import encodeQR from "qr";
import { ArrowLeftRight, Download, Loader2, QrCode, RefreshCw, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { btn, btnPrimary, card, CopyValueButton, field, Note, StatRow } from "@/components/utility-ui";

/* ------------------------------- 1. World Clock ------------------------------- */
const ZONES = [
  { label: "Islamabad / Karachi (PKT)", tz: "Asia/Karachi" },
  { label: "UTC", tz: "UTC" },
  { label: "London (GMT/BST)", tz: "Europe/London" },
  { label: "Frankfurt (CET/CEST)", tz: "Europe/Berlin" },
  { label: "Dubai (GST)", tz: "Asia/Dubai" },
  { label: "Singapore (SGT)", tz: "Asia/Singapore" },
  { label: "New York (EST/EDT)", tz: "America/New_York" },
  { label: "Tokyo (JST)", tz: "Asia/Tokyo" },
];

export function ClockTool() {
  const [now, setNow] = useState(() => new Date());
  const [localTime, setLocalTime] = useState(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  });

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const targetDate = useMemo(() => {
    const [hh = "12", mm = "00"] = localTime.split(":");
    const d = new Date();
    d.setHours(Number(hh) || 0, Number(mm) || 0, 0, 0);
    return d;
  }, [localTime]);

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold">Live NOC Shift Clocks</h2>
            <p className="text-xs text-muted-foreground">Real-time clocks synced to browser UTC offset.</p>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold">
            Compare meeting time (local):
            <input type="time" className={`${field} !w-auto font-mono`} value={localTime} onChange={(e) => setLocalTime(e.target.value)} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {ZONES.map((z) => {
            const liveStr = new Intl.DateTimeFormat("en-GB", { timeZone: z.tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(now);
            const dateStr = new Intl.DateTimeFormat("en-GB", { timeZone: z.tz, weekday: "short", day: "2-digit", month: "short" }).format(now);
            const compareStr = new Intl.DateTimeFormat("en-GB", { timeZone: z.tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(targetDate);
            return (
              <div key={z.tz} className="rounded-xl border border-border bg-background/70 p-3">
                <p className="text-[11px] font-semibold text-muted-foreground">{z.label}</p>
                <p className="mt-1 font-mono text-xl font-bold tabular-nums text-foreground">{liveStr}</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{dateStr} · Compare: <span className="font-mono font-semibold tabular-nums text-foreground">{compareStr}</span></p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------- 2. Currency Converter ------------------------------- */
export function CurrencyTool({ isStaff }: { isStaff: boolean }) {
  const [amount, setAmount] = useState("1000");
  const [from, setFrom] = useState("USD");
  const [to, setTo] = useState("PKR");
  const [refreshTick, setRefreshTick] = useState(0);

  const fxQ = useQuery({
    queryKey: ["utility-fx", refreshTick],
    queryFn: () => apiFetch<any>(refreshTick > 0 && isStaff ? "/my/utility/fx?refresh=1" : "/my/utility/fx"),
  });

  const rates: Record<string, string> = fxQ.data?.rates ?? {};
  const codes = useMemo(() => Object.keys(rates).sort(), [rates]);

  const converted = useMemo(() => {
    const rFrom = Number(rates[from]);
    const rTo = Number(rates[to]);
    const amt = Number(amount);
    if (!Number.isFinite(rFrom) || !Number.isFinite(rTo) || rFrom <= 0 || !Number.isFinite(amt)) return null;
    const unitRate = rTo / rFrom;
    return { total: amt * unitRate, unitRate };
  }, [rates, from, to, amount]);

  const today = new Date().toISOString().slice(0, 10);
  const thirtyAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const histQ = useQuery({
    queryKey: ["utility-fx-hist", from, to],
    queryFn: () => apiFetch<any>(`/my/utility/fx/history?base=${encodeURIComponent(from)}&quote=${encodeURIComponent(to)}&from=${thirtyAgo}&to=${today}`),
    enabled: Boolean(from && to && from !== to),
    retry: false,
  });

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold">Indicative Exchange Rates</h2>
            {fxQ.data && (
              <p className="text-[11px] text-muted-foreground">
                Source: {fxQ.data.provider} · Updated {new Date(fxQ.data.fetchedAt).toLocaleString()}
                {fxQ.data.stale ? ` · Cached (${fxQ.data.ageMinutes}m old)` : ""}
              </p>
            )}
          </div>
          {isStaff && (
            <button type="button" className={btn} onClick={() => setRefreshTick((t) => t + 1)} disabled={fxQ.isFetching}>
              <RefreshCw size={13} className={fxQ.isFetching ? "animate-spin" : ""} /> Refresh rates
            </button>
          )}
        </div>
        {fxQ.data?.stale && fxQ.data?.staleReason && <Note tone="amber">{fxQ.data.staleReason}</Note>}
        {fxQ.isError && <Note tone="red">{(fxQ.error as Error)?.message || "Could not load exchange rates."}</Note>}
        <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_1fr] items-end">
          <label className="space-y-1 text-xs font-semibold">
            Amount
            <input type="number" step="any" className={`${field} font-mono`} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="space-y-1 text-xs font-semibold">
            From
            <select className={field} value={from} onChange={(e) => setFrom(e.target.value)}>
              {(codes.length ? codes : ["USD", "EUR", "GBP", "PKR"]).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <button type="button" className={btn} aria-label="Swap currencies" onClick={() => { setFrom(to); setTo(from); }}>
            <ArrowLeftRight size={13} />
          </button>
          <label className="space-y-1 text-xs font-semibold">
            To
            <select className={field} value={to} onChange={(e) => setTo(e.target.value)}>
              {(codes.length ? codes : ["PKR", "USD", "EUR", "GBP"]).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        </div>
        {converted && (
          <StatRow
            items={[
              { label: `${amount || 0} ${from}`, value: `${converted.total.toLocaleString(undefined, { maximumFractionDigits: 4 })} ${to}`, mono: true },
              { label: `1 ${from}`, value: `${converted.unitRate.toFixed(6)} ${to}`, mono: true },
            ]}
          />
        )}
        {fxQ.data?.disclaimer && <p className="text-[11px] text-muted-foreground">{fxQ.data.disclaimer}</p>}
      </div>

      {histQ.data?.points?.length > 0 && (
        <div className={card}>
          <h3 className="text-xs font-bold text-muted-foreground">30-Day Reference History ({histQ.data.provider})</h3>
          <div className="max-h-48 overflow-auto rounded-xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/50"><tr><th className="px-3 py-1.5">Date</th><th className="px-3 py-1.5">1 {from} in {to}</th></tr></thead>
              <tbody className="divide-y divide-border">
                {[...histQ.data.points].reverse().map((p: { date: string; rate: string }) => (
                  <tr key={p.date}><td className="px-3 py-1.5 font-mono tabular-nums">{p.date}</td><td className="px-3 py-1.5 font-mono tabular-nums">{p.rate}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------- 3. Live Network Diagnostics ------------------------------- */
export function DiagnosticsTool() {
  const [mode, setMode] = useState<"dns" | "ping" | "tcp" | "ip">("dns");
  const [target, setTarget] = useState("1.1.1.1");
  const [dnsType, setDnsType] = useState("A");
  const [ports, setPorts] = useState("80, 443");

  const cfgQ = useQuery({
    queryKey: ["utility-net-cfg"],
    queryFn: () => apiFetch<{ ports: number[]; maxPorts: number; rule: string }>("/my/utility/net/config"),
  });

  const probe = useMutation({
    mutationFn: async () => {
      if (mode === "dns") return apiFetch<any>("/my/utility/net/dns", { method: "POST", body: JSON.stringify({ name: target, type: dnsType }) });
      if (mode === "ping") return apiFetch<any>("/my/utility/net/ping", { method: "POST", body: JSON.stringify({ target }) });
      if (mode === "tcp") return apiFetch<any>("/my/utility/net/tcp", { method: "POST", body: JSON.stringify({ target, ports }) });
      return apiFetch<any>("/my/utility/net/ip-info", { method: "POST", body: JSON.stringify({ ip: target }) });
    },
  });

  return (
    <div className="space-y-4">
      <div className={card}>
        {cfgQ.data && <Note tone="grey">{cfgQ.data.rule} Approved TCP ports: {cfgQ.data.ports.join(", ")}</Note>}
        <div className="flex flex-wrap gap-1.5" role="tablist">
          {([["dns", "DNS Lookup"], ["ping", "ICMP Ping"], ["tcp", "TCP Ports"], ["ip", "IP Ownership (RDAP)"]] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={mode === id} className={mode === id ? btnPrimary : btn} onClick={() => { setMode(id); probe.reset(); }}>
              {label}
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3 items-end">
          <label className="sm:col-span-2 space-y-1 text-xs font-semibold">
            {mode === "ip" ? "Public IP address (blank = your IP)" : "Host name or IP address"}
            <input className={`${field} font-mono`} value={target} onChange={(e) => setTarget(e.target.value)} placeholder={mode === "dns" ? "example.com" : "1.1.1.1"} />
          </label>
          {mode === "dns" && (
            <label className="space-y-1 text-xs font-semibold">
              Record type
              <select className={field} value={dnsType} onChange={(e) => setDnsType(e.target.value)}>
                {["A", "AAAA", "MX", "NS", "TXT", "CNAME", "SOA", "PTR"].map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          )}
          {mode === "tcp" && (
            <label className="space-y-1 text-xs font-semibold">
              Ports (max {cfgQ.data?.maxPorts ?? 5})
              <input className={`${field} font-mono`} value={ports} onChange={(e) => setPorts(e.target.value)} />
            </label>
          )}
        </div>
        <div>
          <button type="button" className={btnPrimary} disabled={probe.isPending} onClick={() => probe.mutate()}>
            {probe.isPending ? <Loader2 size={13} className="animate-spin" /> : null}
            Run check
          </button>
        </div>
        {probe.isError && <Note tone="red">{(probe.error as Error)?.message || "Network probe failed."}</Note>}
        {probe.data && (
          <pre className="max-h-72 overflow-auto rounded-xl border border-border bg-muted/40 p-3 text-xs">{JSON.stringify(probe.data, null, 2)}</pre>
        )}
      </div>
    </div>
  );
}

/* ------------------------------- 4. Platform Status Center ------------------------------- */
export function StatusTool({ go }: { go: (href: string) => void }) {
  const q = useQuery({
    queryKey: ["utility-status"],
    queryFn: () => apiFetch<any>("/my/utility/status"),
    refetchInterval: 20_000,
  });

  if (q.isLoading) return <div className={card}><p className="text-xs text-muted-foreground"><Loader2 size={14} className="inline animate-spin mr-1" />Checking live server status…</p></div>;
  if (q.isError || !q.data) return <Note tone="red">{(q.error as Error)?.message || "Status unavailable."}</Note>;
  const s = q.data;

  return (
    <div className="space-y-4">
      <div className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold">Application & Database Health</h2>
          <button type="button" className={btn} onClick={() => void q.refetch()} disabled={q.isFetching}><RefreshCw size={12} /> Refresh</button>
        </div>
        <StatRow
          items={[
            { label: "Live DB probe", value: s.database?.live?.ok ? `Healthy (${s.database.live.ms} ms)` : (s.database?.live?.error || "Error"), mono: true },
            { label: "API 15m requests", value: s.api?.requests15m ?? 0, mono: true },
            { label: "API p95 latency", value: s.api?.p95Ms != null ? `${s.api.p95Ms} ms` : "—", mono: true },
            { label: "Server uptime", value: `${s.application?.uptimeMinutes ?? 0} min`, mono: true },
          ]}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background/60 px-3.5 py-2.5 text-xs">
          <span>Active alarms: <strong className="font-mono tabular-nums">{s.alarms?.firing ?? 0}</strong> ({s.alarms?.p1p2 ?? 0} P1/P2)</span>
          <button type="button" className={btn} onClick={() => go(s.alarms?.link || "/alarms")}>Open Alarms</button>
        </div>
      </div>
      {!!s.connectors?.length && (
        <div className={card}>
          <h3 className="text-xs font-bold text-muted-foreground">Configured Connectors</h3>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-left text-xs">
              <thead className="bg-muted/50"><tr><th className="px-3 py-2">Connector</th><th className="px-3 py-2">Status</th><th className="px-3 py-2">Detail</th></tr></thead>
              <tbody className="divide-y divide-border">
                {s.connectors.map((c: any) => (
                  <tr key={c.id}><td className="px-3 py-2 font-semibold">{c.name}</td><td className="px-3 py-2">{c.status}</td><td className="px-3 py-2 text-muted-foreground">{c.reason || c.lastError || "—"}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------- 5. Signed QR Labels ------------------------------- */
export function QrTool({ go, initialRef }: { go: (href: string) => void; initialRef?: string }) {
  const [kind, setKind] = useState<"ticket" | "asset">("ticket");
  const [recordId, setRecordId] = useState("");
  const [refInput, setRefInput] = useState(initialRef || "");

  const signMut = useMutation({
    mutationFn: () => apiFetch<{ kind: string; id: number; sig: string; title: string; subtitle: string }>("/my/utility/qr/sign", {
      method: "POST",
      body: JSON.stringify({ kind, id: Number(recordId) }),
    }),
  });

  const verifyMut = useMutation({
    mutationFn: (ref: string) => apiFetch<{ valid: boolean; found?: boolean; reason?: string; kind?: string; id?: number; title?: string; subtitle?: string; href?: string }>("/my/utility/qr/verify", {
      method: "POST",
      body: JSON.stringify({ ref }),
    }),
  });

  useEffect(() => {
    if (initialRef) {
      setRefInput(initialRef);
      verifyMut.mutate(initialRef);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRef]);

  const signedString = signMut.data ? `${signMut.data.kind}.${signMut.data.id}.${signMut.data.sig}` : "";
  const qrUrl = useMemo(() => {
    if (!signedString || typeof window === "undefined") return "";
    const payload = `${window.location.origin}/utility-center?tool=qr&ref=${signedString}`;
    try {
      return encodeQR(payload, "data-url", { scale: 6 });
    } catch {
      return "";
    }
  }, [signedString]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className={card}>
        <h2 className="flex items-center gap-2 text-sm font-bold"><QrCode size={15} /> Issue Signed Label</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-semibold">
            Record type
            <select className={field} value={kind} onChange={(e) => setKind(e.target.value as "ticket" | "asset")}>
              <option value="ticket">Support Ticket</option>
              <option value="asset">Network Asset / Device</option>
            </select>
          </label>
          <label className="space-y-1 text-xs font-semibold">
            Numeric Record ID
            <input type="number" min={1} className={`${field} font-mono`} value={recordId} onChange={(e) => setRecordId(e.target.value)} placeholder="e.g. 12" />
          </label>
        </div>
        <button type="button" className={btnPrimary} disabled={signMut.isPending || !recordId} onClick={() => signMut.mutate()}>
          {signMut.isPending ? <Loader2 size={13} className="animate-spin" /> : null} Sign QR Reference
        </button>
        {signMut.isError && <Note tone="red">{(signMut.error as Error)?.message || "Could not sign reference."}</Note>}
        {signMut.data && (
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-border bg-background/70 p-4">
            {qrUrl && <img src={qrUrl} alt={`QR code for ${signMut.data.title}`} className="h-32 w-32 rounded-lg border border-border bg-white p-1" />}
            <div className="min-w-0 flex-1 space-y-1 text-xs">
              <p className="font-bold">{signMut.data.title}</p>
              <p className="text-muted-foreground">{signMut.data.subtitle}</p>
              <p className="font-mono text-[11px]">{signedString}</p>
              <div className="pt-1 flex flex-wrap gap-2">
                <CopyValueButton text={signedString} label="Copy ref" />
                {qrUrl && <a href={qrUrl} download={`${signedString}.png`} className={btn}><Download size={13} /> Download PNG</a>}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className={card}>
        <h2 className="flex items-center gap-2 text-sm font-bold"><ShieldCheck size={15} /> Verify Scanned Reference</h2>
        <label className="block space-y-1 text-xs font-semibold">
          Reference string (ticket.ID.signature or asset.ID.signature)
          <input className={`${field} font-mono`} value={refInput} onChange={(e) => setRefInput(e.target.value)} placeholder="ticket.42.aBcDeFgHiJkLmNoP" />
        </label>
        <button type="button" className={btnPrimary} disabled={verifyMut.isPending || !refInput.trim()} onClick={() => verifyMut.mutate(refInput.trim())}>
          Verify signature
        </button>
        {verifyMut.isError && <Note tone="red">{(verifyMut.error as Error)?.message || "Verification failed."}</Note>}
        {verifyMut.data && (
          verifyMut.data.valid && verifyMut.data.found ? (
            <div className="space-y-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs">
              <p className="font-bold text-emerald-700 dark:text-emerald-300">Valid signature · {verifyMut.data.title}</p>
              <p className="text-muted-foreground">{verifyMut.data.subtitle}</p>
              {verifyMut.data.href && <button type="button" className={btnPrimary} onClick={() => go(verifyMut.data.href!)}>Open record</button>}
            </div>
          ) : (
            <Note tone="amber">{verifyMut.data.reason || "Invalid or expired reference."}</Note>
          )
        )}
      </div>
    </div>
  );
}

/* ------------------------------- 6. Client PDF Tools ------------------------------- */
export function PdfTool() {
  const [files, setFiles] = useState<File[]>([]);
  const [info, setInfo] = useState<string>("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const onPick = async (picked: FileList | null) => {
    setErr("");
    setInfo("");
    if (!picked?.length) return;
    const list = Array.from(picked);
    setFiles(list);
    try {
      const summaries: string[] = [];
      for (const f of list) {
        const doc = await PDFDocument.load(await f.arrayBuffer());
        summaries.push(`${f.name}: ${doc.getPageCount()} pages`);
      }
      setInfo(summaries.join(" · "));
    } catch {
      setErr("One or more selected files could not be parsed as a PDF.");
    }
  };

  const downloadBytes = (bytes: Uint8Array, name: string) => {
    const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const mergeAll = async () => {
    if (!files.length) return;
    setBusy(true);
    setErr("");
    try {
      const out = await PDFDocument.create();
      for (const f of files) {
        const src = await PDFDocument.load(await f.arrayBuffer());
        const copied = await out.copyPages(src, src.getPageIndices());
        copied.forEach((p) => out.addPage(p));
      }
      downloadBytes(await out.save(), `merged-${Date.now()}.pdf`);
    } catch {
      setErr("Could not merge PDF files (encrypted PDFs cannot be modified in browser).");
    } finally {
      setBusy(false);
    }
  };

  const rotate90 = async () => {
    if (!files[0]) return;
    setBusy(true);
    setErr("");
    try {
      const doc = await PDFDocument.load(await files[0].arrayBuffer());
      for (const p of doc.getPages()) {
        p.setRotation(degrees((p.getRotation().angle + 90) % 360));
      }
      downloadBytes(await doc.save(), `rotated-${files[0].name}`);
    } catch {
      setErr("Could not rotate PDF.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={card}>
      <p className="text-xs text-muted-foreground">Runs locally inside your browser using pdf-lib. Nothing is uploaded.</p>
      <input type="file" accept="application/pdf,.pdf" multiple className={field} onChange={(e) => void onPick(e.target.files)} />
      {info && <Note tone="green">{info}</Note>}
      {err && <Note tone="red">{err}</Note>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} disabled={busy || files.length < 2} onClick={() => void mergeAll()}>Merge PDFs ({files.length})</button>
        <button type="button" className={btn} disabled={busy || !files.length} onClick={() => void rotate90()}>Rotate 90° clockwise</button>
      </div>
    </div>
  );
}

/* ------------------------------- 7. Spreadsheet Preview ------------------------------- */
function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function SheetTool() {
  const [activeSheet, setActiveSheet] = useState(0);
  const previewMut = useMutation({
    mutationFn: async (f: File) => {
      const dataBase64 = arrayBufferToBase64(await f.arrayBuffer());
      return apiFetch<{ sheets: Array<{ name: string; totalRows: number; rows: string[][] }>; note: string }>("/my/utility/sheet-preview", {
        method: "POST",
        body: JSON.stringify({ filename: f.name, dataBase64 }),
      });
    },
    onSuccess: () => setActiveSheet(0),
  });

  const sheets = previewMut.data?.sheets ?? [];
  const cur = sheets[activeSheet];

  return (
    <div className={card}>
      <p className="text-xs text-muted-foreground">Upload an .xlsx or .csv workbook (up to ~8 MB) to inspect sheets in memory without saving anything to disk.</p>
      <input
        type="file"
        accept=".xlsx,.csv"
        className={field}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) previewMut.mutate(f);
          e.target.value = "";
        }}
      />
      {previewMut.isPending && <p className="text-xs text-muted-foreground"><Loader2 size={13} className="inline animate-spin mr-1" />Parsing workbook…</p>}
      {previewMut.isError && <Note tone="red">{(previewMut.error as Error)?.message || "Could not preview file."}</Note>}
      {previewMut.data?.note && <Note tone="grey">{previewMut.data.note}</Note>}
      {sheets.length > 0 && (
        <>
          <div className="flex flex-wrap gap-1.5">
            {sheets.map((s, idx) => (
              <button key={s.name} type="button" className={idx === activeSheet ? btnPrimary : btn} onClick={() => setActiveSheet(idx)}>
                {s.name} ({s.totalRows})
              </button>
            ))}
          </div>
          {cur && (
            <div className="max-h-96 overflow-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <tbody className="divide-y divide-border">
                  {cur.rows.map((r, ri) => (
                    <tr key={ri} className={ri === 0 ? "bg-muted/50 font-bold" : ""}>
                      {r.map((cell, ci) => <td key={ci} className="whitespace-nowrap px-3 py-1.5 font-mono tabular-nums">{cell}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
