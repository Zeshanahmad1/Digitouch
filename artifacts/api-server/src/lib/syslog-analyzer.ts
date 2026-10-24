/**
 * Syslog / SNMP-trap analyzer for Cisco-style devices. Pure code (no database, no network).
 *
 * It does NOT use an AI model: it is a deterministic rule table that recognises predictive-failure messages
 * (overheating, fan / power faults, interface flapping, card / ASIC / optic problems, memory and CPU exhaustion,
 * BGP session loss, unexpected restarts) so a ticket can be opened before anyone complains.
 *
 * Both spellings of the environment facility are accepted (ENVMON and ENVIROMON).
 */
export type Severity = "P1" | "P2" | "P3" | "P4";
export type Category = "environment" | "power" | "link" | "routing" | "hardware" | "optics" | "system";

export type SyslogEvent = {
  host: string;
  facility: string;
  severity: number; // syslog level 0 (emergency) .. 7 (debug)
  mnemonic: string;
  text: string;
  iface: string;
  up: boolean | null; // true / false for "changed state to up/down" and BGP Up/Down, otherwise null
  raw: string;
};

export type Analysis = {
  ruleId: string;
  title: string;
  category: Category;
  severity: Severity;
  status: "firing" | "resolved";
  /** false = recognised but not worth a ticket on its own (for example a single link-down). */
  alert: boolean;
  predictive: boolean;
  dedupeKey: string;
  summary: string;
  event: SyslogEvent;
};

const clip = (v: string, n: number) => v.replace(/[\r\n\t]+/g, " ").trim().slice(0, n);
const MSG = /%([A-Za-z0-9_]+)-(\d)-([A-Za-z0-9_]+)\s*:?\s*(.*)$/s;
const IFACE = /\b(?:Interface|Port|port)\s+([A-Za-z][A-Za-z0-9/.:_-]*[A-Za-z0-9])/;

export function parseSyslogLine(line: string, defaultHost = ""): SyslogEvent | null {
  const raw = clip(String(line ?? ""), 2000);
  const body = raw.replace(/^<\d{1,3}>\s*/, "");
  const m = MSG.exec(body);
  if (!m) return null;
  const header = body.slice(0, m.index);
  const hostMatch = /^(?:[A-Z][a-z]{2}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?\s+)([A-Za-z0-9][A-Za-z0-9._-]*)\s/.exec(header);
  const host = clip(hostMatch?.[1] ?? defaultHost, 120) || "unknown";
  const text = clip(m[4] ?? "", 500);
  const state = /changed state to (up|down)\b/i.exec(text);
  const bgp = /\b(Up|Down)\b/.exec(text);
  return {
    host,
    facility: (m[1] ?? "").toUpperCase(),
    severity: Number(m[2]),
    mnemonic: (m[3] ?? "").toUpperCase(),
    text,
    iface: (IFACE.exec(text)?.[1] ?? "").replace(/[,.]$/, ""),
    up: state ? state[1]!.toLowerCase() === "up" : /^BGP$/.test((m[1] ?? "").toUpperCase()) && bgp ? bgp[1] === "Up" : null,
    raw,
  };
}

/** snmptrapd text, or { trap, host, varbinds } from a forwarder, turned into the same event shape as a syslog line. */
export function eventFromTrap(input: unknown, defaultHost = ""): SyslogEvent | null {
  let name = "", host = defaultHost, iface = "", detail = "";
  if (typeof input === "string") {
    const raw = clip(input, 2000);
    name = /snmpTrapOID(?:\.0)?\s*=\s*OID:\s*(?:[\w-]+::)?([A-Za-z0-9_]+)/.exec(input)?.[1] ?? "";
    iface = /ifDescr(?:\.\d+)?\s*=\s*STRING:\s*"?([^"\s]+)"?/.exec(input)?.[1] ?? "";
    host = defaultHost || /\[UDP:\s*\[([0-9a-fA-F.:]+)\]/.exec(input)?.[1] || "";
    detail = raw;
  } else if (input && typeof input === "object") {
    const o = input as Record<string, unknown>;
    name = String(o.trap ?? o.name ?? "").replace(/^.*::/, "").trim();
    host = String(o.host ?? defaultHost ?? "");
    const vb = (o.varbinds && typeof o.varbinds === "object" ? o.varbinds : {}) as Record<string, unknown>;
    iface = String(vb.ifDescr ?? o.ifDescr ?? "");
    detail = clip(JSON.stringify({ trap: name, ...vb }), 500);
  }
  if (!name) return null;
  const mk = (facility: string, severity: number, mnemonic: string, text: string, up: boolean | null): SyslogEvent => ({
    host: clip(host, 120) || "unknown", facility, severity, mnemonic, text: clip(text, 500), iface: clip(iface, 60), up, raw: clip(detail, 2000),
  });
  switch (name) {
    case "linkDown": return mk("LINK", 3, "UPDOWN", `Interface ${iface || "unknown"}, changed state to down`, false);
    case "linkUp": return mk("LINK", 3, "UPDOWN", `Interface ${iface || "unknown"}, changed state to up`, true);
    case "ciscoEnvMonTemperatureNotification": case "entSensorThresholdNotification": return mk("ENVMON", 3, "TEMP_WARN", "Temperature threshold exceeded (SNMP trap)", null);
    case "ciscoEnvMonFanNotification": return mk("ENVMON", 2, "FAN_FAIL", "Fan failure (SNMP trap)", null);
    case "ciscoEnvMonSupplyStatusChangeNotif": case "ciscoEnvMonVoltageNotification": return mk("ENVMON", 2, "PWR_FAIL", "Power supply fault (SNMP trap)", null);
    case "bgpBackwardTransition": case "bgp4V2BackwardTransition": return mk("BGP", 5, "ADJCHANGE", "neighbor Down (SNMP trap)", false);
    case "bgpEstablished": case "bgp4V2Established": return mk("BGP", 5, "ADJCHANGE", "neighbor Up (SNMP trap)", true);
    case "coldStart": case "warmStart": return mk("SYS", 5, "RESTART", "System restarted (SNMP trap)", null);
    default: return null;
  }
}

/** Counts interface down-events per host+interface inside a window; used to tell a flap from a one-off. */
export class FlapTracker {
  private readonly seen = new Map<string, { t: number; up: boolean }[]>();
  private readonly windowMs: number;
  private readonly maxKeys: number;
  constructor(windowMs = 5 * 60_000, maxKeys = 5000) {
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  /** Returns how many DOWN transitions happened inside the window (including this one). The twin LINK + LINEPROTO message of one transition counts once. */
  record(key: string, up: boolean, now: number): number {
    const list = (this.seen.get(key) ?? []).filter((e) => now - e.t <= this.windowMs);
    const last = list[list.length - 1];
    if (!(last && last.up === up && now - last.t <= 3000)) list.push({ t: now, up });
    this.seen.set(key, list);
    if (this.seen.size > this.maxKeys) {
      for (const [k, v] of this.seen) if (!v.some((e) => now - e.t <= this.windowMs)) this.seen.delete(k);
    }
    return list.filter((e) => !e.up).length;
  }
}

const has = (re: RegExp, e: SyslogEvent) => re.test(`${e.facility} ${e.mnemonic} ${e.text}`);
const ENV_FACILITY = /^(ENV|ENVMON|ENVIROMON|ENVIRONMENT|ENVIRONMENTAL|PLATFORM_ENV|C\d+K_(CHASSIS|ENV|TEMP)|THERMAL|PWR|POWER|PM_SUP)/;

export type AnalyzerOptions = { flapThreshold?: number; flapWindowMs?: number; now?: () => number };

export class SyslogAnalyzer {
  private readonly flaps: FlapTracker;
  private readonly threshold: number;
  private readonly now: () => number;
  constructor(o: AnalyzerOptions = {}) {
    this.threshold = o.flapThreshold ?? 3;
    this.flaps = new FlapTracker(o.flapWindowMs ?? 5 * 60_000);
    this.now = o.now ?? Date.now;
  }

  analyzeLine(line: string, defaultHost = ""): Analysis | null {
    const e = parseSyslogLine(line, defaultHost);
    return e ? this.analyze(e) : null;
  }

  analyzeTrap(input: unknown, defaultHost = ""): Analysis | null {
    const e = eventFromTrap(input, defaultHost);
    return e ? this.analyze(e) : null;
  }

  analyze(e: SyslogEvent): Analysis | null {
    const out = (ruleId: string, title: string, category: Category, severity: Severity, o: { alert?: boolean; predictive?: boolean; status?: "firing" | "resolved"; key?: string; detail?: string } = {}): Analysis => ({
      ruleId, title, category, severity, status: o.status ?? "firing", alert: o.alert ?? true, predictive: o.predictive ?? true,
      dedupeKey: `syslog:${e.host}:${ruleId}${o.key ?? ""}`.toLowerCase().slice(0, 200),
      summary: `${title} on ${e.host}${e.iface ? ` (${e.iface})` : ""}: ${o.detail ?? e.text}`.slice(0, 300),
      event: e,
    });

    // Temperature, fan and power (accepts the ENVMON and ENVIROMON spellings)
    if (ENV_FACILITY.test(e.facility) || /^ENV/.test(e.facility)) {
      if (has(/TEMP|THERMAL|OVERHEAT/i, e)) {
        const hot = e.severity <= 2 || has(/CRIT|SHUTDOWN|SHUT.DOWN|EXCEED/i, e);
        return out("env-temperature", hot ? "Critical temperature" : "Temperature warning", "environment", hot ? "P1" : "P2");
      }
      if (has(/FAN/i, e)) return out("env-fan", "Fan fault", "environment", e.severity <= 2 ? "P1" : "P2");
      if (has(/PWR|POWER|PSU|SUPPLY|VOLT/i, e)) return out("env-power", "Power supply fault", "power", has(/FAIL|LOSS|FAULT|REMOVED|CRIT/i, e) || e.severity <= 2 ? "P1" : "P2");
      if (e.severity <= 3) return out("env-other", "Environmental alert", "environment", "P2");
    }

    // BGP session
    if (e.facility === "BGP" && (e.mnemonic === "ADJCHANGE" || e.up !== null)) {
      const peer = /neighbor\s+(?:\*)?([0-9a-fA-F.:]+)/i.exec(e.text)?.[1] ?? "";
      if (e.up === true) return out("bgp-session", "BGP session restored", "routing", "P1", { status: "resolved", predictive: false, key: `:${peer}` });
      if (e.up === false) return out("bgp-session", "BGP session down", "routing", "P1", { predictive: false, key: `:${peer}` });
    }

    // Interface state: a single event is only noted, repeated down-events inside the window are a flap
    if (/^(LINK|LINEPROTO|ETHPORT|IF|PORT)/.test(e.facility) && e.up !== null) {
      const key = `${e.host}|${e.iface}`.toLowerCase();
      const downs = this.flaps.record(key, e.up, this.now());
      if (downs >= this.threshold) return out("link-flap", "Interface flapping", "link", "P2", { key: `:${e.iface}`, detail: `${downs} down events in 5 minutes; optic, cable or port may be failing` });
      return out(e.up ? "link-up" : "link-down", e.up ? "Interface up" : "Interface down", "link", "P3", { alert: false, predictive: false, status: e.up ? "resolved" : "firing", key: `:${e.iface}` });
    }

    // Cards, ASICs, line cards, parity / ECC errors
    if (e.severity <= 4 && (/^(OIR|DIAG|PLATFORM|CARD|SLOT|LINECARD|MODULE|FABRIC|ASIC|C\d+K_|CMTS|SPA)/.test(e.facility) || has(/PARITY|\bECC\b|UNCORRECTABLE|LINECARD|LINE.CARD|ASIC|\bSEU\b|DIAG.*FAIL|(CARD|SLOT|MODULE).*(FAIL|RESET|CRASH|DEGRAD|ERR)/i, e))) {
      return out("hw-card", "Hardware card degradation", "hardware", e.severity <= 2 ? "P1" : "P2");
    }
    // Optics
    if (has(/SFP|XCVR|TRANSCEIVER|OPTIC|LOW.?LIGHT|RX.?POWER|TX.?POWER|\bDOM\b/i, e) && e.severity <= 5) {
      return out("hw-optic", "Optic / transceiver warning", "optics", "P2", { key: `:${e.iface}` });
    }
    // Memory / CPU exhaustion
    if (has(/MALLOCFAIL|NOMEM|CPUHOG|CPU.?HOG|MEMORY.*(LOW|EXHAUST)|LOW.?MEM/i, e)) return out("sys-resources", "Memory or CPU exhaustion", "system", "P2");
    // Restart
    if (e.facility === "SYS" && /^(RESTART|RELOAD)/.test(e.mnemonic)) return out("sys-restart", "Device restarted", "system", "P2", { predictive: false });
    if (/ERR.?DISABLE|LOOP.?BACK.?DETECT/i.test(`${e.mnemonic} ${e.text}`)) return out("port-errdisable", "Port disabled by error protection", "link", "P3", { alert: false, key: `:${e.iface}` });
    // Anything else that the device itself calls critical
    if (e.severity <= 2) return out("syslog-critical", "Critical syslog message", "system", "P2", { key: `:${e.facility}-${e.mnemonic}` });
    return null;
  }
}
