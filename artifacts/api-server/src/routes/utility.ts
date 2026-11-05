/**
 * Utility Center (daily quick tools). Everything under /my/utility. Calculators run in the browser; only the tools that NEED the server are here:
 *
 *   GET  /my/utility/net/config      approved ports and what this person may probe (desk users)
 *   POST /my/utility/net/dns         DNS lookup (A, AAAA, MX, NS, TXT, CNAME, SOA, PTR)
 *   POST /my/utility/net/ping        ping a public host (ICMP when the host allows it)
 *   POST /my/utility/net/tcp         TCP connect check on approved ports
 *   POST /my/utility/net/ip-info     who owns a public IP (RDAP); empty = the address the server sees for you
 *   GET  /my/utility/fx              exchange rates from the one configured provider (cached, labelled when stale)
 *   GET  /my/utility/fx/history      historical rates when the history provider has the pair
 *   GET  /my/utility/status          uptime & status center (Admin, Super Admin, Cloud Administrator)
 *   POST /my/utility/qr/sign         signed reference for a ticket or an asset the person may open
 *   POST /my/utility/qr/verify       checks a scanned reference and opens it only if the scanner may see the record
 *   POST /my/utility/sheet-preview   preview of an uploaded .xlsx / .csv (read in memory, never stored)
 *
 * Network tools: public addresses only (see lib/net-guard), rate limited per person, every use audited (who, tool, target; never results).
 * Nothing here creates or edits business records.
 */
import { execFile } from "node:child_process";
import dns from "node:dns/promises";
import { Router, type IRouter, type Request, type Response } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { ENTITY, getRow, rows } from "../lib/noc-engine";
import { makeLimiter } from "../lib/connector-notify";
import { requestIp } from "../lib/ip-guard";
import { integrationState, type IntegrationRecord } from "../lib/ops-center";
import { LIVE_CATEGORIES } from "../lib/live-sources";
import { evaluateApi, evaluateDb, sanitizeThresholds, DEFAULT_THRESHOLDS } from "../lib/telemetry";
import { DEFAULT_FX_URL, DEFAULT_HISTORY_URL, FxCache, fetchHistory } from "../lib/util-fx-server";
import { QR_KINDS, parseRef, qrSecret, sign, verify, type QrKind } from "../lib/util-qr";
import { allowedPorts, isNonPublicIp, maskInternal, parsePing, parsePorts, parseTarget, policyFor, resolveTarget, tcpCheck, type Resolver } from "../lib/net-guard";
import { readUpload } from "../lib/xlsx-read";
import { requireDesk } from "./ops-center";
import { store } from "./telemetry";
import { activity, records, type Stored } from "./operation";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const roleOf = (req: Request) => clean(memberOf(req)?.payload.role) || "member";
const notFound = (res: Response) => { res.status(404).json({ error: "Not found" }); return false as const; };
const signedIn = (req: Request, res: Response) => { if (!memberOf(req)) { res.status(401).json({ error: "Unauthorized" }); return false as const; } return true as const; };
const isStaffRole = (req: Request) => ["superadmin", "super_admin", "admin"].includes(roleOf(req));
const nameOf = (req: Request) => clean(memberOf(req)?.payload.name) || "User";

// 30 network operations per person per minute.
const limiters = new Map<number, () => boolean>();
const allowNet = (id: number) => { let l = limiters.get(id); if (!l) { l = makeLimiter(30, 60_000); limiters.set(id, l); } return l(); };
const audit = (req: Request, tool: string, target: string) => activity("Network tool used", "tools", `${nameOf(req)} ran ${tool} on ${target.slice(0, 120)}`).catch(() => undefined);

const lookupAll: Resolver = async (host) => (await dns.lookup(host, { all: true, verbatim: true })) as { address: string; family: number }[];

/** Shared gate for DNS / ping / TCP / IP info: desk users only, rate limited. */
async function gate(req: Request, res: Response): Promise<boolean> {
  if (!signedIn(req, res)) return false;
  if (!(await requireDesk(req, res))) return false;
  if (!allowNet(memberOf(req)!.id)) { res.status(429).json({ error: "Too many network checks. Wait a minute and try again." }); return false; }
  return true;
}

router.get("/my/utility/net/config", async (req, res) => {
  if (!signedIn(req, res) || !(await requireDesk(req, res))) return;
  const policy = policyFor(roleOf(req));
  res.json({ ports: allowedPorts(), maxPorts: 5, internalTargetsAllowed: policy.allowInternal, rule: "Public internet addresses only." + (policy.allowInternal ? " Your account may also check the internal ranges the Cloud Administrator listed." : "") });
});

const DNS_TYPES = ["A", "AAAA", "MX", "NS", "TXT", "CNAME", "SOA", "PTR"] as const;
router.post("/my/utility/net/dns", async (req, res) => {
  if (!(await gate(req, res))) return;
  const type = clean(req.body?.type).toUpperCase() || "A";
  if (!(DNS_TYPES as readonly string[]).includes(type)) return void res.status(400).json({ error: `Choose one of: ${DNS_TYPES.join(", ")}.` });
  const t = parseTarget(req.body?.name);
  if (!t.ok) return void res.status(400).json({ error: t.error });
  const canSeeInternal = policyFor(roleOf(req)).allowInternal;
  const started = Date.now();
  try {
    const r = new dns.Resolver({ timeout: 3000, tries: 2 });
    let name = t.target.kind === "host" ? t.target.host : t.target.ip;
    let answers: string[] = [];
    if (type === "PTR") {
      if (t.target.kind !== "ip") return void res.status(400).json({ error: "Reverse lookup needs an IP address." });
      if (isNonPublicIp(t.target.ip) && !canSeeInternal) return void res.status(400).json({ error: "That address is on a private or internal network. Network tools only check public internet addresses." });
      answers = await r.reverse(t.target.ip);
    } else {
      if (t.target.kind !== "host") return void res.status(400).json({ error: "Enter a host name for this record type." });
      switch (type) {
        case "A": answers = await r.resolve4(name); break;
        case "AAAA": answers = await r.resolve6(name); break;
        case "MX": answers = (await r.resolveMx(name)).sort((a, b) => a.priority - b.priority).map((m) => `${m.priority} ${m.exchange}`); break;
        case "NS": answers = await r.resolveNs(name); break;
        case "CNAME": answers = await r.resolveCname(name); break;
        case "TXT": answers = (await r.resolveTxt(name)).map((x) => x.join("")); break;
        case "SOA": { const s = await r.resolveSoa(name); answers = [`${s.nsname} ${s.hostmaster} serial ${s.serial} refresh ${s.refresh} retry ${s.retry} expire ${s.expire} minttl ${s.minttl}`]; break; }
      }
    }
    await audit(req, `DNS ${type}`, name);
    res.json({ name, type, answers: maskInternal(answers, canSeeInternal), hiddenPrivate: !canSeeInternal && answers.some((a) => isNonPublicIp(a)), ms: Date.now() - started });
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOTFOUND" || code === "ENODATA") return void res.json({ name: clean(req.body?.name), type, answers: [], note: "No records of that type.", ms: Date.now() - started });
    res.status(502).json({ error: "The DNS lookup failed or timed out." });
  }
});

router.post("/my/utility/net/ping", async (req, res) => {
  if (!(await gate(req, res))) return;
  const t = parseTarget(req.body?.target);
  if (!t.ok) return void res.status(400).json({ error: t.error });
  const r = await resolveTarget(t.target, policyFor(roleOf(req)), lookupAll);
  if (!r.ok) return void res.status(r.code === "BLOCKED" ? 403 : 400).json({ error: r.error });
  const address = r.addresses[0];
  await audit(req, "ping", t.target.kind === "host" ? t.target.host : t.target.ip);
  const args = (address.includes(":") ? ["-6"] : ["-4"]).concat(["-c", "4", "-W", "2", "-n", address]); // the validated ADDRESS, never the typed text
  execFile("ping", args, { timeout: 12_000, windowsHide: true }, (err, stdout) => {
    const parsed = parsePing(String(stdout ?? ""));
    if (parsed) return void res.json({ address, ...parsed });
    const missing = err && (err as NodeJS.ErrnoException).code === "ENOENT";
    res.status(501).json({ error: missing ? "ICMP ping is not available on this server. Use the TCP port check instead." : "No ping reply. The host may block ICMP; try the TCP port check.", address, icmpAvailable: !missing });
  });
});

router.post("/my/utility/net/tcp", async (req, res) => {
  if (!(await gate(req, res))) return;
  const t = parseTarget(req.body?.target);
  if (!t.ok) return void res.status(400).json({ error: t.error });
  const p = parsePorts(req.body?.ports, allowedPorts());
  if (!p.ok) return void res.status(400).json({ error: p.error });
  const r = await resolveTarget(t.target, policyFor(roleOf(req)), lookupAll);
  if (!r.ok) return void res.status(r.code === "BLOCKED" ? 403 : 400).json({ error: r.error });
  const address = r.addresses[0];
  await audit(req, `TCP ${p.ports.join(",")}`, t.target.kind === "host" ? t.target.host : t.target.ip);
  res.json({ address, results: await tcpCheck(address, p.ports) });
});

/* ------------------------------ public IP information ------------------------------ */
const rdapCache = new Map<string, { at: number; value: unknown }>();
router.post("/my/utility/net/ip-info", async (req, res) => {
  if (!(await gate(req, res))) return;
  const typed = clean(req.body?.ip);
  const ip = typed || requestIp(req);
  const t = parseTarget(ip);
  if (!t.ok || t.target.kind !== "ip") return void res.status(400).json({ error: "Enter an IP address (or leave it empty for your own)." });
  const own = !typed;
  if (isNonPublicIp(t.target.ip)) return void res.json({ ip, own, public: false, note: "This is a private or internal address, so no public ownership information exists. Network tools only look up public internet addresses." });
  await audit(req, "IP info", t.target.ip);
  const base = (process.env.IPINFO_RDAP_BASE || "https://rdap.org/ip").replace(/\/+$/, "");
  const hit = rdapCache.get(t.target.ip);
  let info = hit && Date.now() - hit.at < 6 * 3600_000 ? hit.value : null;
  if (!info) {
    try {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(`${base}/${encodeURIComponent(t.target.ip)}`, { signal: ctl.signal, headers: { Accept: "application/rdap+json" }, redirect: "error" }).finally(() => clearTimeout(timer));
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as Record<string, any>;
      const orgs = (j.entities ?? []).map((e: any) => (e.vcardArray?.[1] ?? []).find((v: any[]) => v[0] === "fn")?.[3]).filter(Boolean);
      info = { network: j.name ?? null, handle: j.handle ?? null, country: j.country ?? null, range: j.startAddress && j.endAddress ? `${j.startAddress} – ${j.endAddress}` : null, type: j.type ?? null, organizations: orgs.slice(0, 3), source: new URL(base).hostname };
      rdapCache.set(t.target.ip, { at: Date.now(), value: info });
    } catch { return void res.status(502).json({ ip, own, public: true, error: "The ownership registry (RDAP) could not be reached right now." }); }
  }
  let reverse: string[] = [];
  try { reverse = await new dns.Resolver({ timeout: 2000, tries: 1 }).reverse(t.target.ip); } catch { /* no PTR record */ }
  res.json({ ip: t.target.ip, own, public: true, reverseDns: reverse, ...(info as object) });
});

/* --------------------------------- exchange rates --------------------------------- */
const fxFetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => fetch(url, { ...init, redirect: "error" });
const fxUrl = () => process.env.FX_PROVIDER_URL?.trim() || DEFAULT_FX_URL;
let fxCache: FxCache | null = null, fxCacheUrl = "";
const fx = () => {
  if (!fxCache || fxCacheUrl !== fxUrl()) {
    fxCacheUrl = fxUrl();
    fxCache = new FxCache({ url: fxCacheUrl, ttlMs: Math.max(5, Number(process.env.FX_CACHE_MINUTES) || 360) * 60_000, staleAfterMs: 36 * 3600_000, fetcher: fxFetch });
  }
  return fxCache;
};
router.get("/my/utility/fx", async (req, res) => {
  if (!signedIn(req, res)) return;
  const v = await fx().get(req.query.refresh === "1" && isStaffRole(req));
  res.set("Cache-Control", "no-store");
  if ("error" in v) return void res.status(503).json({ error: v.error });
  res.json({ ...v, disclaimer: "Indicative rates for reference only. They are not used for invoices, payments or locked transaction rates." });
});
router.get("/my/utility/fx/history", async (req, res) => {
  if (!signedIn(req, res)) return;
  const r = await fetchHistory(clean(req.query.base).toUpperCase(), clean(req.query.quote).toUpperCase(), clean(req.query.from), clean(req.query.to), fxFetch, process.env.FX_HISTORY_URL === undefined ? DEFAULT_HISTORY_URL : process.env.FX_HISTORY_URL);
  if ("error" in r) return void res.status(404).json(r);
  res.json(r);
});

/* ------------------------------- uptime & status ------------------------------- */
const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
router.get("/my/utility/status", async (req, res) => {
  if (!signedIn(req, res)) return;
  if (!isStaffRole(req)) return void notFound(res);
  const now = Date.now();
  // Database: a real query right now, so "healthy" always means "just proven".
  let dbCheck: { ok: boolean; ms: number | null; error: string | null } = { ok: false, ms: null, error: null };
  const t0 = Date.now();
  try { await withTimeout(db.execute(sql`select 1`), 3000); dbCheck = { ok: true, ms: Date.now() - t0, error: null }; } catch (e) { dbCheck = { ok: false, ms: null, error: e instanceof Error && e.message === "timeout" ? "The database did not answer within 3 seconds." : "The database query failed." }; }
  // Same thresholds the Monitoring page uses (the Cloud Administrator can change them there).
  const saved = (await records("monitor-thresholds").catch(() => []))[0];
  const thresholds = saved ? sanitizeThresholds(saved.payload) : DEFAULT_THRESHOLDS;
  const summary = store.summary(15);
  const api = { ...evaluateApi(summary, thresholds), requests15m: summary.requests, errors5xx15m: summary.errors, p95Ms: summary.p95 };
  const last = store.lastDb();
  const [integrations, alarms] = await Promise.all([rows("ops-integration"), rows("noc-alarm")]);
  const view = integrations.map((r) => {
    const p = r.payload as unknown as IntegrationRecord & { name?: string; category?: string };
    const st = integrationState(p, now);
    const t = (r.payload.lastTest ?? null) as { at?: string; ok?: boolean; error?: string; latencyMs?: number } | null;
    return { id: r.id, name: clean(p.name), category: clean(p.category), status: p.enabled === false ? "disabled" : st.status, stage: st.stage, reason: st.reason, lastCheckAt: t?.at ?? null, lastSuccessAt: (r.payload.lastSuccessAt as string) ?? null, lastError: t && t.ok === false ? clean(t.error) || "Test failed" : null, latencyMs: t?.latencyMs ?? null };
  });
  const isLive = (c: string) => (LIVE_CATEGORIES as readonly string[]).includes(c);
  const firing = alarms.filter((a) => a.payload.status === "firing" && a.payload.suppressed !== true);
  const crit = firing.filter((a) => ["P1", "P2"].includes(clean(a.payload.severity)));
  res.set("Cache-Control", "no-store");
  res.json({
    generatedAt: new Date(now).toISOString(),
    api: { ...api, note: summary.requests === 0 ? "No requests measured yet, so this is not proof of health." : null },
    database: { live: dbCheck, sampler: last ? { ok: last.ok, ms: last.ms, at: new Date(last.t).toISOString() } : null, ...evaluateDb(last, thresholds) },
    application: { startedAt: new Date(store.startedAt).toISOString(), uptimeMinutes: Math.round((now - store.startedAt) / 60000), nodeEnv: process.env.NODE_ENV ?? "unknown" },
    connectors: view.filter((v) => !isLive(v.category)),
    monitoringSources: view.filter((v) => isLive(v.category)),
    alarms: { firing: firing.length, p1p2: crit.length, link: "/alarms" },
    ...(roleOf(req) === "superadmin" ? { providerSettings: {
      fxProvider: fxUrl(), fxHistory: process.env.FX_HISTORY_URL === undefined ? DEFAULT_HISTORY_URL : (process.env.FX_HISTORY_URL || "disabled"), ipInfoRegistry: process.env.IPINFO_RDAP_BASE || "https://rdap.org/ip",
      approvedPorts: allowedPorts(), internalTargetsConfigured: Boolean(process.env.NET_TOOLS_INTERNAL_ALLOW?.trim()), qrSigningConfigured: Boolean(qrSecret()),
      note: "Read-only view. These are server environment settings; secrets are never shown.",
    } } : {}),
  });
});

/* ------------------------------------ QR labels ------------------------------------ */
type Found = { ok: true; title: string; subtitle: string; href: string } | { ok: false };
async function findRecord(req: Request, kind: QrKind, id: number): Promise<Found> {
  if (kind === "ticket") {
    // Same rule as the ticket list: every signed-in desk person may open tickets.
    const row = await getRow(ENTITY.ticket, id);
    if (!row) return { ok: false };
    return { ok: true, title: clean(row.payload.subject) || `Ticket #${id}`, subtitle: `${clean(row.payload.dtReference) || `#${id}`} · ${clean(row.payload.status) || "open"}`, href: `/tickets?ticket=${id}` };
  }
  const row = await getRow("ops-device", id);
  if (!row) return { ok: false };
  return { ok: true, title: clean(row.payload.name) || `Asset #${id}`, subtitle: [clean(row.payload.environment), clean(row.payload.vendor)].filter(Boolean).join(" · ") || "Device", href: "/operations-center" };
}
router.post("/my/utility/qr/sign", async (req, res) => {
  if (!signedIn(req, res) || !(await requireDesk(req, res))) return;
  const secret = qrSecret();
  if (!secret) return void res.status(503).json({ error: "QR signing is not configured. The Cloud Administrator must set UTILITY_QR_SECRET (16+ characters) on the server." });
  const kind = clean(req.body?.kind) as QrKind, id = Number(req.body?.id);
  if (!QR_KINDS.includes(kind) || !Number.isInteger(id) || id <= 0) return void res.status(400).json({ error: "Choose ticket or asset and enter its numeric record ID." });
  const rec = await findRecord(req, kind, id);
  if (!rec.ok) return void res.status(404).json({ error: "That record does not exist." });
  res.json({ kind, id, sig: sign(kind, id, secret), title: rec.title, subtitle: rec.subtitle });
});
router.post("/my/utility/qr/verify", async (req, res) => {
  if (!signedIn(req, res) || !(await requireDesk(req, res))) return;
  const secret = qrSecret();
  if (!secret) return void res.status(503).json({ error: "QR signing is not configured on the server." });
  const ref = parseRef(req.body?.ref);
  if (!ref || !verify(ref.kind, ref.id, ref.sig, secret)) return void res.json({ valid: false, reason: "This code was not issued by this system or has been altered." });
  const rec = await findRecord(req, ref.kind, ref.id);
  if (!rec.ok) return void res.json({ valid: true, found: false, reason: "The code is genuine, but the record no longer exists." });
  res.json({ valid: true, found: true, kind: ref.kind, id: ref.id, title: rec.title, subtitle: rec.subtitle, href: rec.href });
});

/* -------------------------------- spreadsheet preview -------------------------------- */
router.post("/my/utility/sheet-preview", (req, res) => {
  if (!signedIn(req, res)) return;
  const name = clean(req.body?.filename).slice(0, 120);
  const ext = /\.(xlsx|csv)$/i.exec(name)?.[1]?.toLowerCase();
  if (!ext) return void res.status(400).json({ error: "Choose an .xlsx or .csv file." });
  const b64 = clean(req.body?.dataBase64);
  if (!b64 || b64.length > 12 * 1024 * 1024 || !/^[A-Za-z0-9+/=]+$/.test(b64)) return void res.status(400).json({ error: "The file is missing, not valid, or larger than about 8 MB." });
  const buf = Buffer.from(b64, "base64");
  if (ext === "xlsx" && !(buf[0] === 0x50 && buf[1] === 0x4b)) return void res.status(400).json({ error: "That file is not a real .xlsx workbook." });
  try {
    const wb = readUpload(name, buf);
    res.json({ sheets: wb.sheets.slice(0, 5).map((s) => ({ name: s.name, totalRows: s.rows.length, rows: s.rows.slice(0, 200).map((r) => r.slice(0, 30).map((c) => (c.error ? `#${c.error}` : c.value === null ? "" : String(c.value)))) })), note: "Preview only: formulas show their last saved value and nothing is stored." });
  } catch (e) {
    res.status(422).json({ error: e instanceof Error ? e.message.slice(0, 160) : "That file could not be read." });
  }
});

export default router;
