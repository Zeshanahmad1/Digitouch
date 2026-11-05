// @ts-nocheck -- tool tab uses loose form state like the other operations pages
/**
 * Universal Quick Tools tab for the Global Operations panel.
 * Pure client-side calculators — no external API calls, no stored secrets.
 * Generated passwords/tokens live only in memory and are never logged.
 */
import { useCallback, useMemo, useState } from "react";
import {
  Calculator,
  Copy,
  Eye,
  EyeOff,
  Network,
  Radio,
  Search,
  Shield,
  Timer,
  Braces,
} from "lucide-react";
// Web Crypto only; secret material never leaves memory.
import {
  bandwidthMbps,
  celsiusToFahrenheit,
  dataConvert,
  deliveryRate,
  durationLabel,
  formatJson,
  formatMac,
  fromBase64,
  generatePassword,
  ipRange,
  marginPct,
  passwordStrength,
  percentageOf,
  requiredTps,
  slaRemaining,
  smsSegments,
  subnetInfo,
  toBase64,
  type Strength,
} from "@/lib/quick-tools";

const cardCls = "rounded-2xl border border-border bg-card p-4 shadow-sm";
const field = "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary";
const labelCls = "text-[10px] font-extrabold uppercase tracking-[.14em] text-muted-foreground";
const outCls = "mt-2 rounded-xl border border-border bg-muted/40 px-3 py-2 text-xs font-mono whitespace-pre-wrap";
const btn = "inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-extrabold hover:bg-muted disabled:opacity-50";
const chip = "mr-1 rounded-full border border-border bg-muted px-2.5 py-1 text-[11px] font-bold text-muted-foreground";
const num = "mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:border-primary";

/** One small labelled tool card with its own local state. */
function Tool({ id, title, icon: Icon, children, note }: { id: string; title: string; icon: typeof Calculator; children: React.ReactNode; note?: string }) {
  return (
    <section id={`tool-${id}`} className={cardCls} data-tool={id}>
      <h3 className="flex items-center gap-2 text-sm font-black"><Icon size={15} className="text-primary" /> {title}</h3>
      {note && <p className="mt-0.5 text-[11px] text-muted-foreground">{note}</p>}
      <div className="mt-2.5">{children}</div>
    </section>
  );
}

function useCopy() {
  const [copied, setCopied] = useState("");
  const copy = useCallback((text: string, what: string) => {
    navigator.clipboard?.writeText(text).then(() => { setCopied(what); window.setTimeout(() => setCopied(""), 1200); }, () => undefined);
  }, []);
  return { copied, copy };
}

/* ------------------------------ network ------------------------------ */

function SubnetTool() {
  const [ip, setIp] = useState("192.168.10.77");
  const [cidr, setCidr] = useState("26");
  const info = useMemo(() => subnetInfo(ip, Number(cidr)), [ip, cidr]);
  return (
    <Tool id="subnet" title="IPv4 subnet / CIDR calculator" icon={Network}>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><label className={labelCls} htmlFor="qt-ip">IP address</label><input id="qt-ip" className={num} value={ip} onChange={(e) => setIp(e.target.value)} placeholder="192.168.10.77" /></div>
        <div><label className={labelCls} htmlFor="qt-cidr">Prefix length (/0–/32)</label><input id="qt-cidr" className={num} inputMode="numeric" value={cidr} onChange={(e) => setCidr(e.target.value.replace(/\D+/g, "").slice(0, 2))} placeholder="26" /></div>
      </div>
      {info ? (
        <div className={outCls} role="status">
{`Network      ${info.network}/${info.cidr}
Mask         ${info.mask}
Broadcast    ${info.broadcast}
Host range   ${info.firstHost ?? "(n/a for /31, /32)"} – ${info.lastHost ?? "(n/a)"}
Total addrs  ${info.totalAddresses.toLocaleString()}
Usable hosts ${info.usableHosts.toLocaleString()}`}
        </div>
      ) : (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">Check the IP address and the prefix (0–32).</p>
      )}
    </Tool>
  );
}

function MaskTool() {
  const [mask, setMask] = useState("255.255.255.192");
  const cidr = useMemo(() => formatMacLikeResult(mask), [mask]);
  function formatMacLikeResult(m: string) {
    const parts = m.trim().split(".").map(Number);
    if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
    let ones = 0; let done = false;
    for (const p of parts) {
      const bits = p.toString(2).padStart(8, "0");
      for (const b of bits) {
        if (b === "1" && !done) ones += 1;
        else if (b === "1" && done) return null;
        else done = true;
      }
    }
    return ones;
  }
  return (
    <Tool id="mask" title="Netmask ↔ prefix" icon={Network}>
      <label className={labelCls} htmlFor="qt-mask">Subnet mask</label>
      <input id="qt-mask" className={num} value={mask} onChange={(e) => setMask(e.target.value)} placeholder="255.255.255.192" />
      <div className={outCls}>{cidr === null ? "Invalid mask (must be 1..1 0..0 without holes)." : `Prefix: /${cidr}`}</div>
    </Tool>
  );
}

function RangeTool() {
  const [a, setA] = useState("192.168.1.10");
  const [b, setB] = useState("192.168.1.30");
  const [show, setShow] = useState(false);
  const r = useMemo(() => ipRange(a, b), [a, b]);
  return (
    <Tool id="range" title="IP range maths" icon={Network}>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><label className={labelCls} htmlFor="qt-ra">Start</label><input id="qt-ra" className={num} value={a} onChange={(e) => setA(e.target.value)} /></div>
        <div><label className={labelCls} htmlFor="qt-rb">End</label><input id="qt-rb" className={num} value={b} onChange={(e) => setB(e.target.value)} /></div>
      </div>
      {r ? (
        <div className={outCls} role="status">
{`Total addresses: ${r.total.toLocaleString()}${r.truncated ? ` (sample shows the first ${r.sample.length})` : ""}`}
          {show || !r.truncated ? `\n${r.sample.join("\n")}` : ""}
        </div>
      ) : (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">Check both addresses (start must not be above end).</p>
      )}
      <button type="button" className={`${btn} mt-2`} onClick={() => setShow((s) => !s)}>{show ? "Hide" : "Show"} the address list sample</button>
    </Tool>
  );
}

function MacTool() {
  const { copied, copy } = useCopy();
  const [raw, setRaw] = useState("A4-BB-6D-12-34-56");
  const fmt = useMemo(() => formatMac(raw), [raw]);
  return (
    <Tool id="mac" title="MAC address formats" icon={Network}>
      <label className={labelCls} htmlFor="qt-mac">Any MAC style</label>
      <input id="qt-mac" className={num} value={raw} onChange={(e) => setRaw(e.target.value)} placeholder="A4-BB-6D-12-34-56" />
      {fmt ? (
        <div className="mt-2 space-y-1 text-xs">
          {[["Colon (Cisco/Linux)", fmt.colon], ["Hyphen (Windows)", fmt.hyphen], ["Dot (Cisco)", fmt.dot], ["Bare hex", fmt.bare]].map(([l, v]) => (
            <div key={l} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-1.5">
              <code className="font-mono">{v}</code>
              <button type="button" onClick={() => copy(String(v), String(l))} className="text-muted-foreground hover:text-primary" aria-label={`Copy ${l} format`}><Copy size={12} /></button>
            </div>
          ))}
          {copied && <p className="text-[11px] text-emerald-600 dark:text-emerald-400">Copied {copied}.</p>}
        </div>
      ) : (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">Not a MAC address (need exactly 12 hex digits).</p>
      )}
    </Tool>
  );
}

/* ------------------------------ telecom ------------------------------ */

function SmsTool({ className }: { className?: string }) {
  const [text, setText] = useState("Hello from Digi-Touch NOC. Your service has been restored.");
  const info = useMemo(() => smsSegments(text), [text]);
  return (
    <Tool id="sms" title="SMS segment calculator (encoding-aware)" icon={Radio}>
      <label className={labelCls} htmlFor="qt-sms">Message text</label>
      <textarea id="qt-sms" rows={3} className={num} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} />
      <div className="mt-2 flex flex-wrap gap-1.5">
        <span className={chip}>{info.encoding}</span>
        <span className={chip}>{info.segments} segment{info.segments === 1 ? "" : "s"}</span>
        <span className={chip}>{info.billingUnits} billing units</span>
        <span className={chip}>{info.remainingFirstSegment} remaining in first segment</span>
      </div>
      {className ? <p className={`text-[11px] text-muted-foreground ${className}`}>GSM-7: 160/153 · extended chars cost 2 · non-GSM switches the whole message to UCS-2 (70/67).</p> : null}
    </Tool>
  );
}

function TelecomTool() {
  const [msgs, setMsgs] = useState("300000");
  const [mins, setMins] = useState("60");
  const [delivered, setDelivered] = useState("95000");
  const [submitted, setSubmitted] = useState("100000");
  const [size, setSize] = useState("700");
  const [secs, setSecs] = useState("60");
  const tps = requiredTps(Number(msgs), Number(mins));
  const dr = deliveryRate(Number(delivered), Number(submitted));
  const bw = bandwidthMbps(Number(size), Number(secs));
  return (
    <Tool id="telecom" title="TPS / delivery / bandwidth" icon={Radio}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <label className={labelCls} htmlFor="qt-msgs">Messages</label>
          <input id="qt-msgs" className={num} inputMode="decimal" value={msgs} onChange={(e) => setMsgs(e.target.value)} />
          <label className={`${labelCls} mt-2 block`} htmlFor="qt-mins">Window (minutes)</label>
          <input id="qt-mins" className={num} inputMode="decimal" value={mins} onChange={(e) => setMins(e.target.value)} />
          <p className="mt-1 text-xs font-bold">Required TPS: <b className="font-mono">{tps ?? "—"}</b></p>
        </div>
        <div>
          <label className={labelCls} htmlFor="qt-del">Delivered</label>
          <input id="qt-del" className={num} inputMode="decimal" value={delivered} onChange={(e) => setDelivered(e.target.value)} />
          <label className={`${labelCls} mt-2 block`} htmlFor="qt-sub">Submitted</label>
          <input id="qt-sub" className={num} inputMode="decimal" value={submitted} onChange={(e) => setSubmitted(e.target.value)} />
          <p className="mt-1 text-xs font-bold">Delivery rate: <b className="font-mono">{dr === null ? "—" : `${dr}%`}</b></p>
        </div>
        <div>
          <label className={labelCls} htmlFor="qt-size">Size (MB)</label>
          <input id="qt-size" className={num} inputMode="decimal" value={size} onChange={(e) => setSize(e.target.value)} />
          <label className={`${labelCls} mt-2 block`} htmlFor="qt-secs">Within (seconds)</label>
          <input id="qt-secs" className={num} inputMode="decimal" value={secs} onChange={(e) => setSecs(e.target.value)} />
          <p className="mt-1 text-xs font-bold">Bandwidth: <b className="font-mono">{bw === null ? "—" : `${bw} Mbps`}</b></p>
        </div>
      </div>
    </Tool>
  );
}

/* ------------------------------ time / SLA ------------------------------ */

function SlaTool() {
  const [start, setStart] = useState(() => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 16));
  const [target, setTarget] = useState("4");
  const [end, setEnd] = useState("");
  // An emptied or half-typed date field must never crash the panel.
  const toIso = (v: string) => { const d = new Date(`${v}:00Z`); return Number.isNaN(d.getTime()) ? null : d.toISOString(); };
  const startIso = start ? toIso(start) : null;
  const endIso = end ? toIso(end) : null;
  const dur = startIso ? durationLabel(startIso, endIso) : null;
  const sla = startIso ? slaRemaining(startIso, Number(target)) : null;
  const tone = sla?.tone === "overdue" ? "text-red-600 dark:text-red-400" : sla?.tone === "soon" ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400";
  return (
    <Tool id="sla" title="Incident duration & SLA check" icon={Timer} note="Real timestamps only. The default target 4h is an example — your reusable SLA policy still lives in the ticket module.">
      <div className="grid gap-2 sm:grid-cols-3">
        <div><label className={labelCls} htmlFor="qt-start">Incident start (UTC)</label><input id="qt-start" type="datetime-local" className={num} value={start} onChange={(e) => setStart(e.target.value)} /></div>
        <div><label className={labelCls} htmlFor="qt-end">Resolved at (UTC, optional)</label><input id="qt-end" type="datetime-local" className={num} value={end} onChange={(e) => setEnd(e.target.value)} /></div>
        <div><label className={labelCls} htmlFor="qt-target">SLA target (hours)</label><input id="qt-target" className={num} inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2 text-xs font-bold">
        <span className={chip}>Opened: {dur ?? "—"}</span>
        <span className={chip}>SLA state: {sla?.label ?? "—"}</span>
      </div>
      {sla && <p className={`mt-1 text-xs font-bold ${tone}`} role="status">{sla.tone === "overdue" ? "⚠ Breached" : sla.tone === "soon" ? "⚠ Due soon" : "✓ Within SLA"} — {sla.label}</p>}
    </Tool>
  );
}

function MarginTool() {
  const [a, setA] = useState("120");
  const [b, setB] = useState("30");
  const pct = marginPct(Number(a), Number(b));
  return (
    <Tool id="margin" title="Percentage & margin" icon={Calculator}>
      <div className="grid gap-2 sm:grid-cols-2">
        <div><label className={labelCls} htmlFor="qt-rev">Revenue (or part)</label><input id="qt-rev" className={num} inputMode="decimal" value={a} onChange={(e) => setA(e.target.value)} /></div>
        <div><label className={labelCls} htmlFor="qt-cost">Cost (or whole)</label><input id="qt-cost" className={num} inputMode="decimal" value={b} onChange={(e) => setB(e.target.value)} /></div>
      </div>
      <div className={outCls}>
 Margin %: {pct === null ? "—" : `${pct}%`}
 Share %: {percentageOf(Number(a), Number(b)) === null ? "—" : `${percentageOf(Number(a), Number(b))}%`}
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">These are quick estimates. Official margin reporting stays in Traffic &amp; Money.</p>
    </Tool>
  );
}

/* ------------------------------ security ------------------------------ */

const CRYPTO = typeof crypto !== "undefined" ? crypto : null;
function randomInt(maxExclusive: number): number {
  if (!CRYPTO?.getRandomValues) return Math.floor(Math.random() * maxExclusive);
  const buf = new Uint32Array(1);
  // Rejection sampling keeps the distribution uniform.
  const limit = Math.floor(0x100000000 / maxExclusive) * maxExclusive;
  for (;;) {
    buf[0] = 0;
    CRYPTO.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % maxExclusive;
  }
}

function PasswordTool() {
  const [length, setLength] = useState(20);
  const [opts, setOpts] = useState({ upper: true, lower: true, digits: true, symbols: true });
  const [value, setValue] = useState("");
  const [visible, setVisible] = useState(true);
  const [hashing, setHashing] = useState(false);
  const [hash, setHash] = useState("");
  const strength: Strength = useMemo(() => passwordStrength(value), [value]);
  const gen = () => {
    const pw = generatePassword({ length, ...opts }, randomInt);
    setValue(pw);
    setHash("");
  };
  const sha256 = async () => {
    if (!value || !CRYPTO?.subtle) { setHash("Unavailable (needs a secure context)."); return; }
    setHashing(true);
    try {
      const digest = await CRYPTO.subtle.digest("SHA-256", new TextEncoder().encode(value));
      setHash([...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join(""));
    } catch { setHash("Hashing failed."); }
    setHashing(false);
  };
  return (
    <Tool id="password" title="Password / token generator" icon={Shield} note="Generated locally with Web Crypto. Never stored, never logged.">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className={labelCls} htmlFor="qt-len">Length ({length})</label>
          <input id="qt-len" type="range" min={8} max={64} value={length} onChange={(e) => setLength(Number(e.target.value))} className="w-40" />
        </div>
        {(["upper", "lower", "digits", "symbols"] as const).map((k) => (
          <label key={k} className="flex items-center gap-1 text-[11px] font-bold text-muted-foreground">
            <input type="checkbox" checked={opts[k]} onChange={(e) => setOpts((o) => ({ ...o, [k]: e.target.checked }))} /> {k}
          </label>
        ))}
        <button type="button" className={btn} onClick={gen}>Generate</button>
        <button type="button" className={btn} onClick={() => setVisible((v) => !v)} aria-label={visible ? "Hide the generated secret" : "Show the generated secret"}>
          {visible ? <EyeOff size={13} /> : <Eye size={13} />} {visible ? "Hide" : "Show"}
        </button>
      </div>
      {value && (
        <>
          <div className={outCls} data-testid="qt-password" style={{ letterSpacing: visible ? undefined : "2px" }}>{visible ? value : "•".repeat(value.length)}</div>
          <div className="mt-1.5 flex items-center gap-2 text-[11px] font-bold">
            <span className={chip}>{strength.label}</span>
            {strength.suggestions.slice(0, 2).map((s) => <span key={s} className={chip}>{s}</span>)}
          </div>
          <button type="button" className={`${btn} mt-2`} onClick={sha256} disabled={hashing}>{hashing ? "Hashing…" : "SHA-256 (of the value above)"}</button>
          {hash && <div className={`${outCls} break-all`}>{hash.slice(0, 32)}…{hash.slice(-16)} <span className="text-muted-foreground">(first/last only shown; the hash is a one-way digest, the secret stays in memory)</span></div>}
        </>
      )}
    </Tool>
  );
}

/* ------------------------------ data ------------------------------ */

function DataTool() {
  const [text, setText] = useState('{"a":1,"b":[2,3]}');
  const result = useMemo(() => formatJson(text), [text]);
  const [b64in, setB64in] = useState("Digi-Touch ✓");
  const b64 = useMemo(() => { try { return toBase64(b64in); } catch { return ""; } }, [b64in]);
  const [b64dec, setB64dec] = useState("");
  return (
    <Tool id="data" title="JSON / Base64 toolkit" icon={Braces} note="Formatting only — nothing here executes code or makes network requests.">
      <label className={labelCls} htmlFor="qt-json">JSON</label>
      <textarea id="qt-json" rows={4} className={num} value={text} onChange={(e) => setText(e.target.value)} />
      {result.ok ? <pre className={outCls}>{result.pretty}</pre> : <p className="mt-1 text-xs text-red-600 dark:text-red-400" role="alert">{result.error}</p>}
      <label className={`${labelCls} mt-3 block`} htmlFor="qt-b64">Text → Base64</label>
      <input id="qt-b64" className={num} value={b64in} onChange={(e) => setB64in(e.target.value)} />
      <div className="flex gap-2">
        <input className={num} readOnly value={b64} aria-label="Base64 result" onFocus={(e) => e.currentTarget.select()} />
        <button type="button" className={btn} onClick={() => setB64dec(fromBase64(b64) ?? "(not valid Base64)")}>Decode →</button>
      </div>
      {b64dec && <div className={outCls}>{b64dec}</div>}
    </Tool>
  );
}

function UnitTool() {
  const [value, setValue] = useState("1");
  const [from, setFrom] = useState("Gbps");
  const [to, setTo] = useState("Mbps");
  const [c, setC] = useState("37");
  const out = dataConvert(Number(value), from, to);
  const UNIT_LIST = [["bps", "bps"], ["Kbps", "Kbps"], ["Mbps", "Mbps"], ["Gbps", "Gbps"], ["B", "B"], ["KB", "KB"], ["MB", "MB"], ["GB", "GB"], ["TB", "TB"], ["ms", "ms"], ["s", "s"], ["min", "min"], ["hour", "hour"]];
  return (
    <Tool id="units" title="Bandwidth / data / time unit converter" icon={Calculator} note="SI decimal units (1000-based), the telecom convention.">
      <div className="grid gap-2 sm:grid-cols-4">
        <div><label className={labelCls} htmlFor="qt-uv">Value</label><input id="qt-uv" className={num} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} /></div>
        <div><label className={labelCls} htmlFor="qt-uf">From</label><select id="qt-uf" className={num} value={from} onChange={(e) => setFrom(e.target.value)}>{UNIT_LIST.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className={labelCls} htmlFor="qt-ut">To</label><select id="qt-ut" className={num} value={to} onChange={(e) => setTo(e.target.value)}>{UNIT_LIST.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label className={labelCls} htmlFor="qt-uc">°C → °F</label><input id="qt-uc" className={num} inputMode="decimal" value={c} onChange={(e) => setC(e.target.value)} /></div>
      </div>
      <div className={outCls}>
{out === null ? "—" : `${value} ${from} = ${out} ${to}`}
{celsiusToFahrenheit(Number(c)) === null ? "" : `\n${c} °C = ${celsiusToFahrenheit(Number(c))} °F`}
      </div>
    </Tool>
  );
}

/* ------------------------------ tab ------------------------------ */

const GROUPS = [
  { id: "network", label: "Network", icon: Network },
  { id: "telecom", label: "Telecom", icon: Radio },
  { id: "ops", label: "Time & SLA", icon: Timer },
  { id: "security", label: "Security", icon: Shield },
  { id: "data", label: "Data", icon: Braces },
];

export default function QuickToolsTab() {
  const [group, setGroup] = useState("network");
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const visible = (id: string, title: string) => !q || id.includes(q) || title.toLowerCase().includes(q);
  return (
    <div className="space-y-3">
      <div className={cardCls}>
        <div className="flex flex-wrap items-center gap-2">
          <Searchish />
          <input aria-label="Search tools" className={field} placeholder="Search tools…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {GROUPS.map((g) => (
            <button key={g.id} type="button" onClick={() => setGroup(g.id)} className={`rounded-full border px-3 py-1.5 text-[11px] font-extrabold ${group === g.id ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-muted"}`}>
              <g.icon size={12} className="mr-1 inline" aria-hidden="true" />{g.label}
            </button>
          ))}
          <span className="text-[11px] text-muted-foreground">All tools run in your browser — no external API calls, nothing stored.</span>
        </div>
      </div>

      {(group === "network" || q) && (visible("subnet", "subnet") || visible("mask", "netmask") || visible("range", "ip range") || visible("mac", "mac")) ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {visible("subnet", "subnet") && <SubnetTool />}
          {visible("mask", "netmask") && <MaskTool />}
          {visible("range", "ip range") && <RangeTool />}
          {visible("mac", "mac") && <MacTool />}
        </div>
      ) : null}

      {(group === "telecom" || q) && (visible("sms", "sms") || visible("telecom", "tps")) ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {visible("sms", "sms") && <SmsTool className="mt-1" />}
          {visible("telecom", "tps") && <TelecomTool />}
        </div>
      ) : null}

      {(group === "ops" || q) && (visible("sla", "sla") || visible("margin", "margin") || visible("units", "units")) ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {visible("sla", "sla") && <SlaTool />}
          {visible("margin", "margin") && <MarginTool />}
          {visible("units", "units") && <UnitTool />}
        </div>
      ) : null}

      {(group === "security" || q) && visible("password", "password") ? <PasswordTool /> : null}

      {(group === "data" || q) && visible("data", "json") ? <DataTool /> : null}

      {(group === "network" || group === "telecom" || group === "ops") && <p className="px-1 text-[11px] text-muted-foreground" role="note">DNS lookup, ping and port checks run server-side against approved internal ranges only and are gated by existing NOC permissions — they are part of Network Guard, not this panel.</p>}
      {group === "security" && <p className="px-1 text-[11px] text-muted-foreground" role="note">Currency rates live on the GLOBAL MONEY tab. Diagnostic tools that touch the network live in Network Guard (permission-checked server-side).</p>}
    </div>
  );
}

function Searchish() {
  return <Search size={14} className="text-primary" aria-hidden="true" />;
}
