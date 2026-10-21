/**
 * Live problems straight from Zabbix, Prometheus (Alertmanager-style alerts API) and Grafana, using the read-only
 * integrations that are already configured and tested. Pull-based and on demand: nothing is polled in the background.
 *
 * Results are normalised to the SAME alarm shape the webhook uses, so "Import" feeds the existing pipeline
 * (de-duplication by source + external id, incident channel for P1, Slack notice, optional ticket).
 */
import dns from "node:dns/promises";
import { buildAuthHeaders, isPrivateAddress, scrubSecret, type AuthMethod } from "./ops-center";
import { joinUrl } from "./connectors";
import type { NormalizedAlarm, Severity } from "./nms-normalize";

export const LIVE_CATEGORIES = ["zabbix", "prometheus", "grafana"] as const;
export type LiveCategory = (typeof LIVE_CATEGORIES)[number];
export const isLiveCategory = (v: unknown): v is LiveCategory => (LIVE_CATEGORIES as readonly string[]).includes(String(v));

type Fetch = (url: URL, init: RequestInit) => Promise<Response>;
export type LiveDeps = { fetch?: Fetch; lookup?: (host: string) => Promise<{ address: string }[]> };

const MAX_BODY = 512 * 1024;
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const iso = (v: unknown) => { const d = new Date(typeof v === "number" ? v : Date.parse(String(v))); return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString(); };

export function zabbixSeverity(n: unknown): Severity { const v = Number(n); return v >= 5 ? "P1" : v === 4 ? "P2" : v === 3 ? "P3" : "P4"; }
export function wordSeverity(raw: unknown): Severity {
  const v = str(raw).toLowerCase();
  if (/^(critical|page|p1|sev1|disaster|emergency|fatal)$/.test(v)) return "P1";
  if (/^(major|high|error|p2|sev2)$/.test(v)) return "P2";
  if (/^(warning|minor|medium|p3|sev3)$/.test(v)) return "P3";
  return "P4";
}

const alarm = (source: LiveCategory, externalId: string, p: { host: string; summary: string; severity: Severity; startedAt: string; labels?: Record<string, string> }): NormalizedAlarm => ({
  source, externalId, dedupeKey: `${source}:${externalId}`.toLowerCase().slice(0, 200), status: "firing", severity: p.severity, host: p.host, summary: p.summary.slice(0, 300), startedAt: p.startedAt, labels: p.labels ?? {},
});

/** Pure: turns each tool's answer into alarms. Anything unexpected becomes "no problems", never an exception. */
export function parseProblems(source: LiveCategory, body: any): NormalizedAlarm[] {
  if (source === "zabbix") {
    return (Array.isArray(body?.result) ? body.result : []).slice(0, 100).map((p: any) => alarm("zabbix", str(p.eventid), {
      host: str(p.hosts?.[0]?.host ?? p.hosts?.[0]?.name), summary: str(p.name), severity: zabbixSeverity(p.severity), startedAt: iso(Number(p.clock) * 1000),
    })).filter((a: NormalizedAlarm) => a.externalId && a.summary);
  }
  if (source === "prometheus") {
    const list = Array.isArray(body?.data?.alerts) ? body.data.alerts : [];
    return list.filter((a: any) => str(a.state) !== "inactive").slice(0, 100).map((a: any) => {
      const l = a.labels ?? {};
      return alarm("prometheus", `${str(l.alertname)}:${str(l.instance || l.job)}`, { host: str(l.instance || l.job), summary: str(a.annotations?.summary || a.annotations?.description || l.alertname), severity: wordSeverity(l.severity), startedAt: iso(a.activeAt), labels: Object.fromEntries(Object.entries(l).slice(0, 10).map(([k, v]) => [k, str(v)])) });
    }).filter((a: NormalizedAlarm) => a.externalId !== ":" && a.summary);
  }
  const list = Array.isArray(body) ? body : [];
  return list.filter((a: any) => str(a.status?.state) !== "suppressed").slice(0, 100).map((a: any) => {
    const l = a.labels ?? {};
    return alarm("grafana", str(a.fingerprint || l.alertname), { host: str(l.instance || l.host || l.grafana_folder), summary: str(a.annotations?.summary || a.annotations?.description || l.alertname), severity: wordSeverity(l.severity), startedAt: iso(a.startsAt), labels: Object.fromEntries(Object.entries(l).slice(0, 10).map(([k, v]) => [k, str(v)])) });
  }).filter((a: NormalizedAlarm) => a.externalId && a.summary);
}

export function requestFor(source: LiveCategory, endpoint: string): { url: URL; init: RequestInit } {
  if (source === "zabbix") return {
    url: joinUrl(endpoint, "/api_jsonrpc.php"),
    init: { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "problem.get", params: { output: ["eventid", "name", "severity", "clock"], selectHosts: ["host"], recent: true, sortfield: ["eventid"], sortorder: "DESC", limit: 50 } }), headers: { "Content-Type": "application/json-rpc" } },
  };
  if (source === "prometheus") return { url: joinUrl(endpoint, "/api/v1/alerts"), init: { method: "GET" } };
  return { url: joinUrl(endpoint, "/api/alertmanager/grafana/api/v2/alerts?active=true&silenced=false&inhibited=false"), init: { method: "GET" } };
}

export type LiveResult = { ok: true; alarms: NormalizedAlarm[] } | { ok: false; error: string };

export async function fetchProblems(i: { category: LiveCategory; endpoint: string; authMethod: AuthMethod; apiKeyHeader: string; secret: string; allowPrivate: boolean }, deps: LiveDeps = {}): Promise<LiveResult> {
  try {
    const { url, init } = requestFor(i.category, i.endpoint);
    if (url.protocol !== "https:") throw new Error("Only https:// addresses are used.");
    if (!i.allowPrivate) {
      const addrs = await (deps.lookup ?? ((h: string) => dns.lookup(h, { all: true })))(url.hostname);
      if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw new Error("The address resolves to a private network address, which is not allowed.");
    }
    const headers = { Accept: "application/json", "User-Agent": "Digi-Touch-NOC-LiveSources/1", ...(init.headers as Record<string, string> | undefined), ...buildAuthHeaders(i.authMethod, i.secret, i.apiKeyHeader) };
    const res = await (deps.fetch ?? ((u, o) => fetch(u, o)))(url, { ...init, headers, redirect: "manual", signal: AbortSignal.timeout(10_000) });
    if (res.status === 401 || res.status === 403) return { ok: false, error: `The system rejected the credentials (HTTP ${res.status}).` };
    if (!res.ok) return { ok: false, error: `The system answered HTTP ${res.status}.` };
    const text = (await res.text()).slice(0, MAX_BODY);
    let body: any = null;
    try { body = JSON.parse(text); } catch { return { ok: false, error: "The system did not answer with JSON." }; }
    if (i.category === "zabbix" && body?.error) return { ok: false, error: "Zabbix rejected the request." };
    return { ok: true, alarms: parseProblems(i.category, body) };
  } catch (e) {
    return { ok: false, error: scrubSecret(e instanceof Error ? (e.name === "TimeoutError" ? "Timed out after 10 seconds." : e.message) : String(e), i.secret) };
  }
}
