import { useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { btn, btnPrimary, card, CopyValueButton, field, Note, StatRow } from "@/components/utility-ui";

/* ------------------------------- 1. IPv4 Subnet ------------------------------- */
function parseIpv4(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip.trim());
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((n) => n < 0 || n > 255)) return null;
  return (((parts[0] << 24) >>> 0) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function fmtIpv4(n: number): string {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}

export function SubnetTool() {
  const [input, setInput] = useState("10.24.12.5/24");

  const parsed = useMemo(() => {
    const [ipStr = "", prefixStr = "24"] = input.trim().split("/");
    const ip = parseIpv4(ipStr);
    const prefix = Number(prefixStr);
    if (ip === null || !Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
      return null;
    }
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    const wildcard = (~mask) >>> 0;
    const network = (ip & mask) >>> 0;
    const broadcast = (network | wildcard) >>> 0;
    const total = 2 ** (32 - prefix);
    const usable = prefix === 32 ? 1 : prefix === 31 ? 2 : Math.max(0, total - 2);
    const firstHost = prefix >= 31 ? network : (network + 1) >>> 0;
    const lastHost = prefix >= 31 ? broadcast : (broadcast - 1) >>> 0;
    const firstOctet = (network >>> 24) & 255;
    const secondOctet = (network >>> 16) & 255;
    const isPrivate =
      firstOctet === 10 ||
      (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31) ||
      (firstOctet === 192 && secondOctet === 168);
    const isCgnat = firstOctet === 100 && secondOctet >= 64 && secondOctet <= 127;
    return {
      cidr: `${fmtIpv4(network)}/${prefix}`,
      mask: fmtIpv4(mask),
      wildcard: fmtIpv4(wildcard),
      network: fmtIpv4(network),
      broadcast: fmtIpv4(broadcast),
      range: `${fmtIpv4(firstHost)} – ${fmtIpv4(lastHost)}`,
      usable: usable.toLocaleString(),
      total: total.toLocaleString(),
      scope: isPrivate ? "RFC 1918 Private" : isCgnat ? "RFC 6598 CGNAT" : "Public / Routable",
    };
  }, [input]);

  return (
    <div className={card}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[240px] flex-1 space-y-1 text-xs font-semibold">
          IPv4 address / prefix (CIDR)
          <input className={`${field} font-mono`} value={input} onChange={(e) => setInput(e.target.value)} placeholder="192.168.10.0/24" />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {["10.0.0.0/8", "172.16.4.12/22", "192.168.1.40/27", "100.64.10.1/30"].map((ex) => (
            <button key={ex} type="button" className={btn} onClick={() => setInput(ex)}>{ex}</button>
          ))}
        </div>
      </div>
      {!parsed ? (
        <Note tone="amber">Enter a valid IPv4 CIDR block such as 10.24.12.5/24.</Note>
      ) : (
        <>
          <StatRow
            items={[
              { label: "Canonical CIDR", value: parsed.cidr, mono: true },
              { label: "Subnet mask", value: parsed.mask, mono: true },
              { label: "Wildcard mask", value: parsed.wildcard, mono: true },
              { label: "Usable hosts", value: parsed.usable, mono: true },
            ]}
          />
          <StatRow
            items={[
              { label: "Network ID", value: parsed.network, mono: true },
              { label: "Broadcast", value: parsed.broadcast, mono: true },
              { label: "Usable range", value: parsed.range, mono: true },
              { label: "Address scope", value: parsed.scope },
            ]}
          />
        </>
      )}
    </div>
  );
}

/* ------------------------------- 2. IPv6 Tool ------------------------------- */
function parseIpv6(raw: string): string[] | null {
  const clean = raw.trim().toLowerCase().split("%")[0].split("/")[0];
  if (!clean) return null;
  const halves = clean.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = halves.length === 2 ? 8 - left.length - right.length : 0;
  if (missing < 0 || (halves.length === 1 && left.length !== 8)) return null;
  const groups = halves.length === 2 ? [...left, ...Array(missing).fill("0"), ...right] : left;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => g.padStart(4, "0"));
}

function compressIpv6(expanded: string[]): string {
  const short = expanded.map((g) => g.replace(/^0+/, "") || "0");
  let bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
  for (let i = 0; i < 8; i++) {
    if (short[i] === "0") {
      if (curStart === -1) curStart = i;
      curLen += 1;
      if (curLen > bestLen) { bestStart = curStart; bestLen = curLen; }
    } else {
      curStart = -1;
      curLen = 0;
    }
  }
  if (bestLen < 2) return short.join(":");
  const before = short.slice(0, bestStart).join(":");
  const after = short.slice(bestStart + bestLen).join(":");
  return `${before}::${after}`;
}

export function Ipv6Tool() {
  const [input, setInput] = useState("2001:db8:85a3::8a2e:370:7334/64");

  const info = useMemo(() => {
    const [, prefixRaw = "64"] = input.trim().split("/");
    const prefix = Number(prefixRaw);
    const expanded = parseIpv6(input);
    if (!expanded || !Number.isInteger(prefix) || prefix < 0 || prefix > 128) return null;
    const full = expanded.join(":");
    const compressed = compressIpv6(expanded);
    const type =
      full.startsWith("fe80:") ? "Link-local unicast (fe80::/10)" :
      full.startsWith("fc") || full.startsWith("fd") ? "Unique local (fc00::/7)" :
      full.startsWith("ff") ? "Multicast (ff00::/8)" :
      full === "0000:0000:0000:0000:0000:0000:0000:0001" ? "Loopback (::1)" :
      full.startsWith("2001:0db8:") ? "Documentation prefix (2001:db8::/32)" :
      "Global unicast";
    const sub64Count = prefix <= 64 ? `2^${64 - prefix} /64 subnets` : "Host subnet (< /64)";
    return { full, compressed: `${compressed}/${prefix}`, type, sub64Count };
  }, [input]);

  return (
    <div className={card}>
      <label className="block space-y-1 text-xs font-semibold">
        IPv6 address or prefix
        <input className={`${field} font-mono`} value={input} onChange={(e) => setInput(e.target.value)} />
      </label>
      {!info ? (
        <Note tone="amber">Enter a valid IPv6 address with optional /prefix length (0–128).</Note>
      ) : (
        <StatRow
          items={[
            { label: "Compressed notation", value: info.compressed, mono: true },
            { label: "Expanded 128-bit", value: info.full, mono: true },
            { label: "Address class", value: info.type },
            { label: "Routing /64 capacity", value: info.sub64Count },
          ]}
        />
      )}
    </div>
  );
}

/* ------------------------------- 3. MAC Tool ------------------------------- */
export function MacTool() {
  const [input, setInput] = useState("00:1a:2b:3c:4d:5e");

  const parsed = useMemo(() => {
    const hex = input.replace(/[^0-9a-f]/gi, "").toUpperCase();
    if (hex.length !== 12) return null;
    const octets = hex.match(/.{2}/g)!;
    const b0 = parseInt(octets[0], 16);
    const multicast = (b0 & 1) === 1;
    const local = (b0 & 2) === 2;
    const euiFirst = (b0 ^ 2).toString(16).padStart(2, "0").toLowerCase();
    const eui64 = `fe80::${euiFirst}${octets[1].toLowerCase()}:${octets[2].toLowerCase()}ff:fe${octets[3].toLowerCase()}:${octets[4].toLowerCase()}${octets[5].toLowerCase()}`;
    return {
      colon: octets.join(":"),
      hyphen: octets.join("-").toLowerCase(),
      cisco: `${octets[0]}${octets[1]}.${octets[2]}${octets[3]}.${octets[4]}${octets[5]}`.toLowerCase(),
      oui: octets.slice(0, 3).join(":"),
      scope: `${multicast ? "Multicast" : "Unicast"} · ${local ? "Locally administered" : "Universally administered (OUI)"}`,
      eui64,
    };
  }, [input]);

  return (
    <div className={card}>
      <label className="block space-y-1 text-xs font-semibold">
        MAC address (any delimiter)
        <input className={`${field} font-mono`} value={input} onChange={(e) => setInput(e.target.value)} placeholder="00:1a:2b:3c:4d:5e" />
      </label>
      {!parsed ? (
        <Note tone="amber">Enter 12 hexadecimal characters representing a 48-bit MAC address.</Note>
      ) : (
        <>
          <StatRow
            items={[
              { label: "Colon format", value: parsed.colon, mono: true },
              { label: "Hyphen format", value: parsed.hyphen, mono: true },
              { label: "Cisco dot format", value: parsed.cisco, mono: true },
              { label: "OUI prefix", value: parsed.oui, mono: true },
            ]}
          />
          <StatRow
            items={[
              { label: "Address bit flags", value: parsed.scope },
              { label: "IPv6 EUI-64 link-local", value: parsed.eui64, mono: true },
            ]}
          />
        </>
      )}
    </div>
  );
}

/* ------------------------------- 4. Data & Bandwidth Units ------------------------------- */
const BIT_UNITS: Record<string, number> = {
  bps: 1,
  Kbps: 1_000,
  Mbps: 1_000_000,
  Gbps: 1_000_000_000,
  Bps: 8,
  KBps: 8_000,
  MBps: 8_000_000,
  MiBps: 8 * 1024 * 1024,
};

export function UnitsTool() {
  const [rateVal, setRateVal] = useState("100");
  const [rateUnit, setRateUnit] = useState("Mbps");
  const [fileGb, setFileGb] = useState("10");

  const bps = Math.max(0, Number(rateVal) || 0) * (BIT_UNITS[rateUnit] ?? 1);
  const transferSec = bps > 0 ? ((Math.max(0, Number(fileGb) || 0) * 8 * 1_000_000_000) / bps) : 0;

  return (
    <div className={card}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-xs font-semibold">
          Throughput value
          <input type="number" min="0" step="any" className={`${field} font-mono`} value={rateVal} onChange={(e) => setRateVal(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs font-semibold">
          Unit
          <select className={field} value={rateUnit} onChange={(e) => setRateUnit(e.target.value)}>
            {Object.keys(BIT_UNITS).map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold">
          Payload size (GB, decimal)
          <input type="number" min="0" step="any" className={`${field} font-mono`} value={fileGb} onChange={(e) => setFileGb(e.target.value)} />
        </label>
      </div>
      <StatRow
        items={[
          { label: "Mbps", value: (bps / 1_000_000).toLocaleString(undefined, { maximumFractionDigits: 4 }), mono: true },
          { label: "Gbps", value: (bps / 1_000_000_000).toLocaleString(undefined, { maximumFractionDigits: 6 }), mono: true },
          { label: "MB/s (decimal)", value: (bps / 8_000_000).toLocaleString(undefined, { maximumFractionDigits: 4 }), mono: true },
          { label: "Transfer duration", value: transferSec ? `${Math.floor(transferSec / 60)}m ${Math.round(transferSec % 60)}s` : "—", mono: true },
        ]}
      />
    </div>
  );
}

/* ------------------------------- 5. SMS Segment Calculator ------------------------------- */
const GSM7_RE = /^[@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&'()*+,\-./0-9:;<=>?¡A-ZÄÖÑÜ§¿a-zäöñüà^{}\\[~\]|€]*$/;
const GSM7_EXT = new Set(["^", "{", "}", "\\", "[", "~", "]", "|", "€"]);

export function SmsTool() {
  const [text, setText] = useState("Digi-Touch NOC Alert: Route latency stabilized on Core-01.");

  const stats = useMemo(() => {
    const isGsm = GSM7_RE.test(text);
    if (isGsm) {
      let units = 0;
      for (const ch of text) units += GSM7_EXT.has(ch) ? 2 : 1;
      const single = units <= 160;
      const segments = units === 0 ? 0 : single ? 1 : Math.ceil(units / 153);
      const limit = single ? 160 : segments * 153;
      return { encoding: "GSM-7", chars: text.length, units, segments, remaining: Math.max(0, limit - units) };
    }
    const chars = text.length;
    const single = chars <= 70;
    const segments = chars === 0 ? 0 : single ? 1 : Math.ceil(chars / 67);
    const limit = single ? 70 : segments * 67;
    return { encoding: "UCS-2 (Unicode)", chars, units: chars * 2, segments, remaining: Math.max(0, limit - chars) };
  }, [text]);

  return (
    <div className={card}>
      <label className="block space-y-1 text-xs font-semibold">
        SMS message payload
        <textarea rows={4} className={field} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type SMS body to inspect encoding and SMPP segment parts…" />
      </label>
      <StatRow
        items={[
          { label: "Detected charset", value: stats.encoding },
          { label: "Characters", value: stats.chars, mono: true },
          { label: "SMPP segments", value: stats.segments, mono: true },
          { label: "Remaining in part", value: stats.remaining, mono: true },
        ]}
      />
    </div>
  );
}

/* ------------------------------- 6. Telecom VoIP & Erlang-B ------------------------------- */
const CODECS = [
  { id: "g711", name: "G.711 (64 kbps)", payloadKbps: 64, pps: 50 },
  { id: "g729", name: "G.729 (8 kbps)", payloadKbps: 8, pps: 50 },
  { id: "opus32", name: "Opus 32 kbps", payloadKbps: 32, pps: 50 },
  { id: "amrwb", name: "AMR-WB (23.85 kbps)", payloadKbps: 23.85, pps: 50 },
];

function erlangB(trunks: number, erlangs: number): number {
  let invB = 1;
  for (let n = 1; n <= trunks; n++) {
    invB = 1 + (n / Math.max(erlangs, 0.0001)) * invB;
  }
  return 1 / invB;
}

export function TelecomTool() {
  const [codecId, setCodecId] = useState("g711");
  const [calls, setCalls] = useState(50);
  const [erlangs, setErlangs] = useState(35);
  const [trunks, setTrunks] = useState(45);

  const codec = CODECS.find((c) => c.id === codecId) ?? CODECS[0];
  // Ethernet(14) + IP(20) + UDP(8) + RTP(12) = 54 bytes = 432 bits per packet
  const overheadKbps = (432 * codec.pps) / 1000;
  const perCallKbps = codec.payloadKbps + overheadKbps;
  const totalMbps = (perCallKbps * Math.max(0, calls)) / 1000;
  const blockingPct = erlangB(Math.max(1, Math.min(1000, trunks)), Math.max(0.1, erlangs)) * 100;

  return (
    <div className={card}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-xs font-semibold">
          Voice codec (20ms framing)
          <select className={field} value={codecId} onChange={(e) => setCodecId(e.target.value)}>
            {CODECS.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold">
          Concurrent calls
          <input type="number" min={1} max={100000} className={`${field} font-mono`} value={calls} onChange={(e) => setCalls(Number(e.target.value))} />
        </label>
        <label className="space-y-1 text-xs font-semibold">
          Offered traffic (Erlangs)
          <input type="number" min={0.1} step="0.5" className={`${field} font-mono`} value={erlangs} onChange={(e) => setErlangs(Number(e.target.value))} />
        </label>
        <label className="space-y-1 text-xs font-semibold">
          SIP channels / trunks
          <input type="number" min={1} max={1000} className={`${field} font-mono`} value={trunks} onChange={(e) => setTrunks(Number(e.target.value))} />
        </label>
      </div>
      <StatRow
        items={[
          { label: "Wire bandwidth / call", value: `${perCallKbps.toFixed(1)} kbps`, mono: true },
          { label: "Total bidirectional", value: `${totalMbps.toFixed(2)} Mbps`, mono: true },
          { label: "Erlang-B blocking", value: `${blockingPct.toFixed(2)}%`, mono: true },
          { label: "IP/UDP/RTP overhead", value: `${overheadKbps.toFixed(1)} kbps`, mono: true },
        ]}
      />
    </div>
  );
}

/* ------------------------------- 7. SLA Downtime Calculator ------------------------------- */
function fmtDur(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, `${rem}s`].filter(Boolean).join(" ");
}

export function SlaTool() {
  const [pct, setPct] = useState("99.95");
  const num = Math.max(0, Math.min(100, Number(pct) || 0));
  const downFrac = Math.max(0, 1 - num / 100);

  return (
    <div className={card}>
      <div className="flex flex-wrap items-end gap-3">
        <label className="w-48 space-y-1 text-xs font-semibold">
          Availability target (%)
          <input type="number" min={90} max={100} step="0.001" className={`${field} font-mono`} value={pct} onChange={(e) => setPct(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {["99.5", "99.9", "99.95", "99.99", "99.999"].map((p) => (
            <button key={p} type="button" className={btn} onClick={() => setPct(p)}>{p}%</button>
          ))}
        </div>
      </div>
      <StatRow
        items={[
          { label: "Daily outage budget", value: fmtDur(downFrac * 86400), mono: true },
          { label: "Weekly outage budget", value: fmtDur(downFrac * 7 * 86400), mono: true },
          { label: "30-day month budget", value: fmtDur(downFrac * 30 * 86400), mono: true },
          { label: "365-day year budget", value: fmtDur(downFrac * 365 * 86400), mono: true },
        ]}
      />
    </div>
  );
}

/* ------------------------------- 8. Password Generator ------------------------------- */
function generateSecret(len: number, upper: boolean, digits: boolean, symbols: boolean): string {
  const lower = "abcdefghijklmnopqrstuvwxyz";
  const u = upper ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "";
  const d = digits ? "0123456789" : "";
  const s = symbols ? "!@#$%^&*()-_=+[]{}:;?" : "";
  const pool = lower + u + d + s;
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => pool[n % pool.length]).join("");
}

export function PasswordTool() {
  const [len, setLen] = useState(20);
  const [upper, setUpper] = useState(true);
  const [digits, setDigits] = useState(true);
  const [symbols, setSymbols] = useState(true);
  const [value, setValue] = useState(() => generateSecret(20, true, true, true));

  const regen = () => setValue(generateSecret(len, upper, digits, symbols));
  const poolSize = 26 + (upper ? 26 : 0) + (digits ? 10 : 0) + (symbols ? 21 : 0);
  const entropy = Math.round(len * Math.log2(poolSize));

  return (
    <div className={card}>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-muted/40 p-3">
        <code className="min-w-0 flex-1 break-all text-sm font-bold text-foreground">{value}</code>
        <button type="button" className={btnPrimary} onClick={regen}><RefreshCw size={13} /> Regenerate</button>
        <CopyValueButton text={value} />
      </div>
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <label className="flex items-center gap-2 font-semibold">
          Length: <span className="font-mono tabular-nums">{len}</span>
          <input type="range" min={8} max={64} value={len} onChange={(e) => { const n = Number(e.target.value); setLen(n); setValue(generateSecret(n, upper, digits, symbols)); }} />
        </label>
        <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={upper} onChange={(e) => { setUpper(e.target.checked); setValue(generateSecret(len, e.target.checked, digits, symbols)); }} /> A–Z</label>
        <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={digits} onChange={(e) => { setDigits(e.target.checked); setValue(generateSecret(len, upper, e.target.checked, symbols)); }} /> 0–9</label>
        <label className="flex items-center gap-1.5 font-semibold"><input type="checkbox" checked={symbols} onChange={(e) => { setSymbols(e.target.checked); setValue(generateSecret(len, upper, digits, e.target.checked)); }} /> Symbols</label>
        <span className="ml-auto font-mono text-muted-foreground tabular-nums">~{entropy} bits entropy</span>
      </div>
    </div>
  );
}

/* ------------------------------- 9. Hash & Encoding ------------------------------- */
export function HashTool() {
  const [input, setInput] = useState("digi-touch-noc");
  const [hashes, setHashes] = useState<{ sha256: string; sha512: string }>({ sha256: "", sha512: "" });

  useEffect(() => {
    let cancelled = false;
    const enc = new TextEncoder().encode(input);
    const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
    void Promise.all([crypto.subtle.digest("SHA-256", enc), crypto.subtle.digest("SHA-512", enc)]).then(([a, b]) => {
      if (!cancelled) setHashes({ sha256: toHex(a), sha512: toHex(b) });
    });
    return () => { cancelled = true; };
  }, [input]);

  const base64 = useMemo(() => {
    try { return btoa(unescape(encodeURIComponent(input))); } catch { return ""; }
  }, [input]);

  const urlEncoded = useMemo(() => encodeURIComponent(input), [input]);

  return (
    <div className={card}>
      <label className="block space-y-1 text-xs font-semibold">
        Input text (computed locally in browser)
        <textarea rows={3} className={`${field} font-mono`} value={input} onChange={(e) => setInput(e.target.value)} />
      </label>
      {[
        ["SHA-256", hashes.sha256],
        ["SHA-512", hashes.sha512],
        ["Base64", base64],
        ["URL encoded", urlEncoded],
      ].map(([label, val]) => (
        <div key={label} className="flex items-center gap-2 rounded-xl border border-border bg-background/60 px-3 py-2">
          <span className="w-24 shrink-0 text-[11px] font-bold text-muted-foreground">{label}</span>
          <code className="min-w-0 flex-1 truncate text-xs text-foreground">{val || "—"}</code>
          <CopyValueButton text={val} />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------- 10. JSON & XML Formatter ------------------------------- */
function jsonToXml(val: unknown, tag = "root", depth = 0): string {
  const pad = "  ".repeat(depth);
  if (val === null || val === undefined) return `${pad}<${tag} />`;
  if (Array.isArray(val)) return val.map((item) => jsonToXml(item, tag === "root" ? "item" : tag, depth)).join("\n");
  if (typeof val === "object") {
    const inner = Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => jsonToXml(v, k.replace(/[^a-zA-Z0-9_-]/g, "_"), depth + 1))
      .join("\n");
    return `${pad}<${tag}>\n${inner}\n${pad}</${tag}>`;
  }
  const esc = String(val).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `${pad}<${tag}>${esc}</${tag}>`;
}

export function JsonXmlTool() {
  const [raw, setRaw] = useState('{"ticket":"DTT-4821","severity":"P2","carrier":"Alaris Core"}');
  const [error, setError] = useState("");
  const [xml, setXml] = useState("");

  const format = (spaces: number) => {
    try {
      const parsed = JSON.parse(raw);
      setRaw(JSON.stringify(parsed, null, spaces));
      setXml("");
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid JSON");
    }
  };

  const toXml = () => {
    try {
      const parsed = JSON.parse(raw);
      setXml(jsonToXml(parsed));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Invalid JSON");
    }
  };

  return (
    <div className={card}>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPrimary} onClick={() => format(2)}>Pretty JSON</button>
        <button type="button" className={btn} onClick={() => format(0)}>Minify JSON</button>
        <button type="button" className={btn} onClick={toXml}>Convert to XML</button>
        <CopyValueButton text={xml || raw} />
      </div>
      {error && <Note tone="red">{error}</Note>}
      <textarea rows={8} className={`${field} font-mono`} value={raw} onChange={(e) => setRaw(e.target.value)} />
      {xml && <pre className="max-h-64 overflow-auto rounded-xl border border-border bg-muted/40 p-3 text-xs">{xml}</pre>}
    </div>
  );
}

/* ------------------------------- 11. CSV Inspector ------------------------------- */
function parseCsvRows(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (inQuotes && text[i + 1] === '"') { cur += '"'; i += 1; }
      else inQuotes = !inQuotes;
    } else if (!inQuotes && c === sep) {
      row.push(cur);
      cur = "";
    } else if (!inQuotes && (c === "\n" || c === "\r")) {
      if (c === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cur);
      if (row.some((x) => x !== "")) rows.push(row);
      row = [];
      cur = "";
    } else {
      cur += c;
    }
  }
  row.push(cur);
  if (row.some((x) => x !== "")) rows.push(row);
  return rows;
}

export function CsvTool() {
  const [sep, setSep] = useState(",");
  const [raw, setRaw] = useState("carrier,asr_pct,acd_sec,margin_usd\nTier1-EU,62.4,195,1420.50\nTier2-MEA,54.1,164,890.15");
  const rows = useMemo(() => parseCsvRows(raw, sep), [raw, sep]);
  const headers = rows[0] ?? [];
  const body = rows.slice(1);
  const asJson = useMemo(() => {
    if (!headers.length) return "[]";
    return JSON.stringify(body.map((r) => Object.fromEntries(headers.map((h, i) => [h || `col_${i + 1}`, r[i] ?? ""]))), null, 2);
  }, [headers, body]);

  return (
    <div className={card}>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-xs font-semibold">
          Delimiter
          <select className={field} value={sep} onChange={(e) => setSep(e.target.value)}>
            <option value=",">Comma (,)</option>
            <option value=";">Semicolon (;)</option>
            <option value={"\t"}>Tab</option>
          </select>
        </label>
        <span className="text-xs text-muted-foreground tabular-nums">{body.length} rows · {headers.length} columns</span>
        <div className="ml-auto"><CopyValueButton text={asJson} label="Copy JSON" /></div>
      </div>
      <textarea rows={4} className={`${field} font-mono`} value={raw} onChange={(e) => setRaw(e.target.value)} />
      {!!rows.length && (
        <div className="max-h-64 overflow-auto rounded-xl border border-border">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/50">
              <tr>{headers.map((h, i) => <th key={i} className="px-3 py-2 font-bold">{h || `Col ${i + 1}`}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-border">
              {body.slice(0, 100).map((r, ri) => (
                <tr key={ri}>{headers.map((_, ci) => <td key={ci} className="px-3 py-1.5 font-mono tabular-nums">{r[ci] ?? ""}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------- 12. HTTP / URL / JWT Inspector ------------------------------- */
function decodeBase64Url(part: string): string {
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  return decodeURIComponent(escape(atob(b64)));
}

export function ApiTool() {
  const [urlInput, setUrlInput] = useState("https://api.example.com/v1/alarms?severity=P1&status=firing");
  const [jwtInput, setJwtInput] = useState("");

  const urlParsed = useMemo(() => {
    try {
      const u = new URL(urlInput.trim());
      return { origin: u.origin, pathname: u.pathname, params: [...u.searchParams.entries()] };
    } catch {
      return null;
    }
  }, [urlInput]);

  const jwtParsed = useMemo(() => {
    const s = jwtInput.trim();
    if (!s) return null;
    const parts = s.split(".");
    if (parts.length < 2) return { error: "A JWT has header.payload.signature segments." };
    try {
      const header = JSON.parse(decodeBase64Url(parts[0]));
      const payload = JSON.parse(decodeBase64Url(parts[1]));
      return { header, payload };
    } catch {
      return { error: "Could not decode JWT Base64Url JSON segments." };
    }
  }, [jwtInput]);

  return (
    <div className="space-y-4">
      <div className={card}>
        <label className="block space-y-1 text-xs font-semibold">
          URL & query string parser
          <input className={`${field} font-mono`} value={urlInput} onChange={(e) => setUrlInput(e.target.value)} />
        </label>
        {urlParsed ? (
          <div className="space-y-2 text-xs">
            <p className="font-mono text-muted-foreground">Origin: <strong className="text-foreground">{urlParsed.origin}</strong> · Path: <strong className="text-foreground">{urlParsed.pathname}</strong></p>
            {urlParsed.params.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/50"><tr><th className="px-3 py-1.5">Parameter</th><th className="px-3 py-1.5">Value</th></tr></thead>
                  <tbody className="divide-y divide-border">{urlParsed.params.map(([k, v], idx) => <tr key={idx}><td className="px-3 py-1.5 font-mono font-semibold">{k}</td><td className="px-3 py-1.5 font-mono">{v}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </div>
        ) : <Note tone="amber">Enter a full URL including https:// to parse parameters.</Note>}
      </div>

      <div className={card}>
        <label className="block space-y-1 text-xs font-semibold">
          JWT claim inspector (read-only, client-side decode — does not verify signature)
          <textarea rows={2} className={`${field} font-mono`} value={jwtInput} onChange={(e) => setJwtInput(e.target.value)} placeholder="Paste a JWT (eyJ…) to inspect header and claims" />
        </label>
        {jwtParsed && ("error" in jwtParsed ? <Note tone="amber">{jwtParsed.error}</Note> : (
          <pre className="max-h-60 overflow-auto rounded-xl border border-border bg-muted/40 p-3 text-xs">{JSON.stringify(jwtParsed, null, 2)}</pre>
        ))}
      </div>
    </div>
  );
}
