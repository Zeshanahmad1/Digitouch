/**
 * Turns the webhook payloads of common NMS/OSS tools into ONE alarm shape.
 * Supported: zabbix, grafana, alertmanager (Prometheus), prtg, solarwinds, generic.
 * Pure functions, no I/O, so they are fully unit-tested.
 */
export type Severity = "P1" | "P2" | "P3" | "P4";
export type NormalizedAlarm = {
  source: string;
  externalId: string;
  dedupeKey: string;
  status: "firing" | "resolved";
  severity: Severity;
  host: string;
  summary: string;
  startedAt: string;
  labels: Record<string, string>;
};

export const SUPPORTED_SOURCES = ["zabbix", "grafana", "alertmanager", "prtg", "solarwinds", "generic"] as const;

const P1_WORDS = /\b(fib(?:er|re) cut|node down|site down|bgp[^.]{0,30}\bdown|session down|peer down|power (?:failure|loss)|loss of signal|\blos\b|link down|outage)\b/i;
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const iso = (v: unknown): string => {
  const raw = str(v);
  if (!raw) return new Date().toISOString();
  const n = Number(raw);
  const d = Number.isFinite(n) && /^\d{9,13}$/.test(raw) ? new Date(raw.length <= 10 ? n * 1000 : n) : new Date(raw);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
};

function mapSeverity(source: string, raw: string): Severity {
  const v = raw.toLowerCase();
  if (source === "zabbix") return ({ disaster: "P1", high: "P2", average: "P3", warning: "P4" } as Record<string, Severity>)[v] ?? "P4";
  if (source === "solarwinds") return ({ critical: "P1", serious: "P2", warning: "P3" } as Record<string, Severity>)[v] ?? "P4";
  if (source === "prtg") return ({ "5": "P1", "4": "P2", "3": "P3" } as Record<string, Severity>)[v] ?? "P4";
  if (/^(critical|page|p1|sev1|disaster|emergency|fatal)$/.test(v)) return "P1";
  if (/^(major|high|error|p2|sev2)$/.test(v)) return "P2";
  if (/^(warning|minor|medium|p3|sev3)$/.test(v)) return "P3";
  return "P4";
}

/** A fiber cut / node down / BGP down is always treated as P1 while it is firing. */
function escalate(sev: Severity, status: "firing" | "resolved", text: string): Severity {
  return status === "firing" && P1_WORDS.test(text) ? "P1" : sev;
}

function build(source: string, p: Omit<NormalizedAlarm, "source" | "dedupeKey" | "severity"> & { rawSeverity: string }): NormalizedAlarm {
  const base = mapSeverity(source, p.rawSeverity);
  const key = `${source}:${p.externalId || `${p.host}:${p.summary}`}`.toLowerCase().slice(0, 200);
  return {
    source, externalId: p.externalId, dedupeKey: key, status: p.status,
    severity: escalate(base, p.status, `${p.summary} ${p.host}`),
    host: p.host, summary: p.summary, startedAt: p.startedAt, labels: p.labels,
  };
}

export function normalizeAlarm(source: string, body: any): NormalizedAlarm[] {
  const src = String(source ?? "").toLowerCase();
  if (!SUPPORTED_SOURCES.includes(src as never)) return [];
  const b = body && typeof body === "object" ? body : {};
  const out: NormalizedAlarm[] = [];

  if (src === "grafana" || src === "alertmanager") {
    for (const a of Array.isArray(b.alerts) ? b.alerts : []) {
      const labels: Record<string, string> = {};
      for (const [k, v] of Object.entries(a.labels ?? {})) labels[k] = str(v);
      out.push(build(src, {
        externalId: str(a.fingerprint) || str(labels.alertname) + ":" + str(labels.instance),
        status: str(a.status).toLowerCase() === "resolved" ? "resolved" : "firing",
        rawSeverity: str(labels.severity),
        host: str(labels.instance || labels.host || labels.site),
        summary: str(a.annotations?.summary || a.annotations?.description || labels.alertname),
        startedAt: iso(a.startsAt), labels,
      }));
    }
  } else if (src === "zabbix") {
    out.push(build(src, {
      externalId: str(b.event_id || b.eventid),
      status: /^(ok|resolved)$/i.test(str(b.status || b.event_value)) ? "resolved" : "firing",
      rawSeverity: str(b.severity),
      host: str(b.host || b.hostname),
      summary: str(b.trigger_name || b.name || b.subject),
      startedAt: iso(b.event_time || b.clock || b.eventdate), labels: { trigger_id: str(b.trigger_id) },
    }));
  } else if (src === "prtg") {
    const status = str(b.status).toLowerCase();
    out.push(build(src, {
      externalId: str(b.sensorid || b.sensor_id) || `${str(b.device)}:${str(b.sensor)}`,
      status: /^(up|ok|resolved)/.test(status) ? "resolved" : "firing",
      rawSeverity: str(b.priority),
      host: str(b.device || b.host),
      summary: str(b.message || `${str(b.sensor)} is ${str(b.status)}`),
      startedAt: iso(b.datetime || b.timestamp), labels: { probe: str(b.probe), group: str(b.group) },
    }));
  } else if (src === "solarwinds") {
    const active = b.AlertActive ?? b.alertActive;
    out.push(build(src, {
      externalId: str(b.ObjectID || b.AlertObjectID || b.alertId),
      status: active === false || /^(false|0|resolved)$/i.test(str(active)) ? "resolved" : "firing",
      rawSeverity: str(b.Severity || b.severity),
      host: str(b.NodeName || b.node || b.host),
      summary: str(b.AlertName ? `${b.AlertName}: ${b.Message ?? ""}` : b.Message),
      startedAt: iso(b.TriggeredDateTime || b.timestamp), labels: {},
    }));
  } else {
    out.push(build("generic", {
      externalId: str(b.id || b.externalId),
      status: /^(resolved|ok|up|closed)$/i.test(str(b.status)) ? "resolved" : "firing",
      rawSeverity: str(b.severity),
      host: str(b.host), summary: str(b.summary || b.message || b.title),
      startedAt: iso(b.startedAt || b.time), labels: {},
    }));
  }
  return out.filter((a) => a.summary || a.host);
}
