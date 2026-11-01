/**
 * Traffic Ops service (Phase 2, 3, 4, 5): route quality, fraud shield, A2P wallboard, route incidents, message trace, on-call paging, cockpit, audit.
 * Same contract as MoneyService: methods take the signed-in person and return { status, body } or a file.
 */
import { isDay, daysBetween, inRange, dayOf } from "./traffic-core";
import type { TrafficBucket } from "./traffic-core";
import { traceLookup, wallboard, routeIncidents, sanitizeHeartbeat, DEFAULT_WALL } from "./noc-traffic";
import type { Heartbeat, TraceEntry } from "./noc-traffic";
import { atRiskClientRoutes, proposeRoutes, scorecards, vendorStats, fakeDlr } from "./route-quality";
import type { Probe } from "./route-quality";
import { activeBlocks, scanFraud, blockProposal } from "./fraud-shield";
import type { FraudAlert } from "./fraud-shield";
import { advancePage, ackPage, ackMinutes, deliver, newPage, resolveOnCall } from "./oncall-pager";
import type { Page } from "./oncall-pager";
import { buildCockpit, boardPackPdf, boardPackText } from "./cockpit";
import type { Ctx } from "./cockpit";
import { verifyChain } from "./traffic-hardening";
import type { AuditEntry } from "./traffic-hardening";
import { outstanding, stateOf } from "./traffic-billing";
import type { Invoice, RateEntry } from "./traffic-billing";
import type { Actor, ApprovalRequest } from "./approvals";
import { E, FIN_MANAGE, FIN_VIEW, NOC_MANAGE, NOC_VIEW, ROUTE_MANAGE, Kit, allowed, bad, clean, forbid, isObj, ok } from "./traffic-store";
import type { Deps, Res } from "./traffic-store";
import { normalizeDlr, normalizeMsisdn, hashWith, maskMsisdn, parseTs } from "./traffic-core";
import type { CreditPosition } from "./traffic-billing";

/** The part of MoneyService the ops side needs (kept as an interface so each side can be tested alone). */
export interface MoneyLike {
  loadBuckets(from?: string, to?: string): Promise<TrafficBucket[]>;
  approvalCreate(a: Actor, b: Record<string, unknown>): Promise<Res>;
  pendingApprovalCount(): Promise<number>;
  creditPositions(): Promise<CreditPosition[]>;
}

const SYSTEM: Actor = { id: 0, name: "Traffic monitor", role: "superadmin" };

export class OpsService {
  readonly kit: Kit;
  readonly d: Deps;
  private money: MoneyLike;
  constructor(d: Deps, money: MoneyLike) { this.d = d; this.money = money; this.kit = new Kit(d); }
  private nowDay(): string { return this.d.now().toISOString().slice(0, 10); }
  private hourCutoff(hours: number): string { return new Date(this.d.now().getTime() - hours * 3600000).toISOString().slice(0, 13); }

  /* ================================ route quality ================================ */
  async routing(a: Actor, q: { hours?: number }): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Route quality");
    const hours = Math.min(24 * 30, Math.max(1, Number(q.hours) || 24 * 7));
    const cut = this.hourCutoff(hours);
    const { ws } = await this.kit.workspace();
    const st = await this.kit.settings();
    const stats = vendorStats(await this.money.loadBuckets(cut.slice(0, 10), undefined), (b) => b.hour >= cut);
    return ok({ hours, policy: st.quality, stats, proposals: proposeRoutes(ws, stats, st.quality), at_risk: atRiskClientRoutes(ws, stats, st.quality) });
  }
  async scorecards(a: Actor, q: { days?: number }): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Vendor scorecards");
    const days = Math.min(90, Math.max(1, Number(q.days) || 7));
    const cut = this.hourCutoff(days * 24);
    const { ws } = await this.kit.workspace();
    const st = await this.kit.settings();
    const stats = vendorStats(await this.money.loadBuckets(cut.slice(0, 10), undefined), (b) => b.hour >= cut);
    const probes = await this.probes();
    return ok({ days, scorecards: scorecards(ws, stats, probes, st.quality), fake_dlr: fakeDlr(probes) });
  }
  /** Writes the proposed prices into the billing workspace as Staging (the same state the LCR daemon uses). Going live still needs the rate-deploy approval. */
  async routingStage(a: Actor, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, ROUTE_MANAGE)) return forbid("Staging route changes");
    const items = Array.isArray(b.items) ? b.items.filter(isObj) : [];
    if (!items.length) return bad("Choose at least one proposal.");
    const { ws } = await this.kit.workspace();
    const st = await this.kit.settings();
    const cut = this.hourCutoff(24 * 7);
    const stats = vendorStats(await this.money.loadBuckets(cut.slice(0, 10), undefined), (x) => x.hour >= cut);
    const props = proposeRoutes(ws, stats, st.quality);
    let n = 0;
    const next = ws.client_rates.map((r) => {
      if (!items.some((i) => i.client_id === r.client_id && i.mcc_mnc === r.mcc_mnc)) return r;
      const p = props.find((x) => x.client_id === r.client_id && x.mcc_mnc === r.mcc_mnc);
      if (!p || r.manual_override_lock) return r;
      n++;
      return { ...r, custom_rate: p.proposed_rate, approval_status: "Staging" as const };
    });
    if (n) await this.kit.saveWorkspace({ ...ws, client_rates: next });
    await this.kit.audit(a, "routing.stage", { staged: n });
    return ok({ staged: n });
  }

  private async probes(): Promise<Probe[]> { const r = await this.kit.single(E.probe); return (r?.payload.probes as Probe[] | undefined) ?? []; }
  /** Test-SMS results: { vendor_id, mcc_mnc, sent_at, dlr, handset_received (true / false / null while unchecked), dlr_ms }. Keeps the newest 3000. */
  async probeAdd(a: Actor, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, NOC_MANAGE)) return forbid("Test-SMS results");
    const list = (Array.isArray(b.probes) ? b.probes : []).filter(isObj).slice(0, 500);
    const rows: Probe[] = [];
    for (const p of list) {
      const sent = parseTs(p.sent_at);
      const mcc = clean(p.mcc_mnc, 8);
      if (!clean(p.vendor_id, 64) || !sent || !/^\d{3}-\d{2,3}$/.test(mcc)) continue;
      rows.push({ vendor_id: clean(p.vendor_id, 64), mcc_mnc: mcc, sent_at: sent, dlr: normalizeDlr(p.dlr), handset_received: typeof p.handset_received === "boolean" ? p.handset_received : null, dlr_ms: Number.isFinite(Number(p.dlr_ms)) && Number(p.dlr_ms) >= 0 ? Math.round(Number(p.dlr_ms)) : null });
    }
    if (!rows.length) return bad("No valid test result was found. Each needs vendor_id, mcc_mnc (like 410-01), sent_at and dlr.");
    const all = [...(await this.probes()), ...rows].slice(-3000);
    await this.kit.saveSingle(E.probe, { probes: all });
    await this.kit.audit(a, "probe.add", { added: rows.length });
    return ok({ added: rows.length, total: all.length, fake_dlr: fakeDlr(all) }, 201);
  }
  async probeList(a: Actor): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Test-SMS results");
    const all = await this.probes();
    return ok({ probes: all.slice(-200).reverse(), fake_dlr: fakeDlr(all) });
  }

  /* ================================ fraud shield ================================ */
  async fraudScan(a: Actor | "scheduler"): Promise<Res> {
    const actor = a === "scheduler" ? SYSTEM : a;
    if (!allowed(actor, NOC_MANAGE)) return forbid("Fraud scan");
    const st = await this.kit.settings();
    const from = new Date(this.d.now().getTime() - (st.fraud.history_days + 2) * 86400000).toISOString().slice(0, 10);
    const alerts = scanFraud(await this.money.loadBuckets(from, undefined), this.d.now(), st.fraud);
    const existing = await this.d.store.records(E.fraud);
    let created = 0;
    for (const al of alerts) {
      const rec = existing.find((r) => r.payload.key === al.key);
      if (rec) { if (rec.payload.status === "open") await this.d.store.update(E.fraud, rec.id, { ...rec.payload, ...al, status: "open" }); continue; }
      await this.d.store.create(E.fraud, { ...al, status: "open", detected_at: this.d.now().toISOString() });
      created++;
      if (al.severity === "high") await this.d.raiseAlarm({ source: "traffic-fraud", externalId: al.key, dedupeKey: `fraud:${al.key}`.slice(0, 200), status: "firing", severity: "P2", host: `${al.client_id} / ${al.mcc_mnc}`, summary: `${al.type.replace(/_/g, " ")}: ${al.evidence[0] ?? ""}`.slice(0, 300), startedAt: this.d.now().toISOString(), labels: { client: al.client_id, mcc_mnc: al.mcc_mnc } }).catch((err) => this.d.log("fraud alarm failed", err));
    }
    if (created) await this.kit.audit(actor, "fraud.scan", { new_alerts: created });
    return ok({ found: alerts.length, new: created });
  }
  async fraudList(a: Actor, q: { status?: string }): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Fraud shield");
    let rows = (await this.d.store.records(E.fraud)).map((r) => ({ ...r.payload, id: r.id }) as Record<string, unknown> & { id: number });
    if (q.status) rows = rows.filter((r) => r.status === q.status);
    return ok({ alerts: rows.sort((x, y) => Number(y.score) - Number(x.score)).slice(0, 200), blocks: activeBlocks(await this.blocks(), this.d.now()) });
  }
  async fraudAct(a: Actor, id: number, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, NOC_MANAGE)) return forbid("Fraud actions");
    const rec = await this.d.store.one(E.fraud, id);
    if (!rec) return bad("Not found", 404);
    if (b.action === "dismiss") {
      if (!clean(b.note, 200)) return bad("Say why this alert is not fraud.");
      await this.d.store.update(E.fraud, id, { ...rec.payload, status: "dismissed", note: clean(b.note, 200), dismissed_by: a.name });
      await this.kit.audit(a, "fraud.dismiss", { id, key: rec.payload.key, note: clean(b.note, 200) });
      return ok({ id, status: "dismissed" });
    }
    if (b.action !== "propose_block") return bad("Action must be dismiss or propose_block.");
    const prop = blockProposal(rec.payload as unknown as FraudAlert, Number(b.hours) || 24);
    const r = await this.money.approvalCreate(a, { kind: "route_block", title: `Block ${prop.mcc_mnc} for ${prop.client_id}: ${prop.reason}`, payload: { client_id: prop.client_id, mcc_mnc: prop.mcc_mnc, hours: prop.hours, reason: prop.reason, alert_key: prop.alert_key, evidence: prop.evidence } });
    if (r.status < 400) await this.d.store.update(E.fraud, id, { ...rec.payload, status: "proposed" });
    return r;
  }
  private async blocks(): Promise<Array<{ client_id: string; mcc_mnc: string; until: string }>> {
    return (await this.d.store.records(E.block)).map((r) => ({ client_id: clean(r.payload.client_id, 64), mcc_mnc: clean(r.payload.mcc_mnc, 8), until: clean(r.payload.until, 40) }));
  }
  /** For the SMS gateway (token): destinations that must not be sent for a client, and clients that are suspended. */
  async blocklist(): Promise<Res> {
    const { ws } = await this.kit.workspace();
    return ok({ generated_at: this.d.now().toISOString(), blocks: activeBlocks(await this.blocks(), this.d.now()), suspended_clients: ws.profiles.filter((p) => p.status === "Suspended" && p.entity_type !== "VENDOR").map((p) => p.carrier_id) });
  }

  /* ================================ wallboard, incidents, vendor escalation ================================ */
  async heartbeat(raw: unknown): Promise<Res> {
    const list = Array.isArray(raw) ? raw : isObj(raw) && Array.isArray(raw.beats) ? raw.beats : [raw];
    let n = 0;
    const recs = await this.d.store.records(E.beat);
    for (const item of list.slice(0, 100)) {
      const hb = sanitizeHeartbeat(item);
      if (!hb) continue;
      const rec = recs.find((r) => r.payload.vendor_id === hb.vendor_id);
      if (rec) await this.d.store.update(E.beat, rec.id, hb as unknown as Record<string, unknown>); else await this.d.store.create(E.beat, hb as unknown as Record<string, unknown>);
      n++;
    }
    return n ? ok({ accepted: n }, 202) : bad("Send { vendor_id, bind: up|down|degraded, tps, tps_limit, queue_depth, ts }.");
  }
  private async wallRows() {
    const { ws } = await this.kit.workspace();
    const st = await this.kit.settings();
    const cut = this.hourCutoff(3);
    const recent = vendorStats(await this.money.loadBuckets(cut.slice(0, 10), undefined), (b) => b.hour >= cut);
    const beats = (await this.d.store.records(E.beat)).map((r) => r.payload as unknown as Heartbeat);
    const vendors = ws.profiles.filter((p) => p.entity_type === "VENDOR" && p.status === "Active").map((p) => p.carrier_id);
    return { ws, st, recent, rows: wallboard(beats, recent, vendors, this.d.now(), st.quality, DEFAULT_WALL) };
  }
  async wallboard(a: Actor): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Wallboard");
    const w = await this.wallRows();
    const cut = this.hourCutoff(1);
    const hourBuckets = (await this.money.loadBuckets(cut.slice(0, 10), undefined)).filter((b) => b.hour >= cut);
    const totals = hourBuckets.reduce((t, b) => ({ submitted: t.submitted + b.submitted, delivered: t.delivered + b.delivered }), { submitted: 0, delivered: 0 });
    const pages = (await this.d.store.records(E.page)).filter((r) => r.payload.acked_by === null && r.payload.resolved === false).length;
    return ok({ generated_at: this.d.now().toISOString(), vendors: w.rows, last_hour: totals, open_pages: pages, counts: { ok: w.rows.filter((r) => r.status === "ok").length, warn: w.rows.filter((r) => r.status === "warn").length, crit: w.rows.filter((r) => r.status === "crit").length, unknown: w.rows.filter((r) => r.status === "unknown").length } });
  }
  /** Looks at every route, opens an alarm (and, for P1, a page to the on-call person) and prepares the vendor e-mail. Safe to run every minute: repeats are de-duplicated. */
  async incidentsRun(a: Actor | "scheduler"): Promise<Res> {
    const actor = a === "scheduler" ? SYSTEM : a;
    if (!allowed(actor, NOC_MANAGE)) return forbid("Route incidents");
    const w = await this.wallRows();
    const tierOf = (mcc: string) => { const c = w.ws.client_rates.filter((r) => r.mcc_mnc === mcc).map((r) => w.ws.profiles.find((p) => p.carrier_id === r.client_id)?.traffic_tier ?? "Silver"); return c.includes("Platinum") ? "Platinum" : c.includes("Gold") ? "Gold" : "Silver"; };
    const incidents = routeIncidents({ rows: w.rows, recent: w.recent, db: w.ws, policy: w.st.quality, tierOf, sender: w.st.seller.name });
    const pages = await this.d.store.records(E.page);
    const keys = new Set(incidents.map((i) => i.key));
    for (const inc of incidents) {
      const alarm = { source: "traffic", externalId: inc.key, dedupeKey: `traffic:${inc.key}`.slice(0, 200), status: "firing" as const, severity: inc.severity, host: inc.vendor_id, summary: `${inc.title}. ${inc.summary}${inc.failover_to ? ` Suggested failover: ${inc.failover_to}.` : ""}`.slice(0, 300), startedAt: this.d.now().toISOString(), labels: { vendor: inc.vendor_id, mcc_mnc: inc.mcc_mnc ?? "" } };
      await this.d.raiseAlarm(alarm).catch((err) => this.d.log("route alarm failed", err));
      if (inc.severity === "P1" && !pages.some((r) => r.payload.incident_key === inc.key && r.payload.acked_by === null && r.payload.resolved === false)) await this.pageCreate(actor, { incident_key: inc.key, severity: "P1", message: inc.title, alarm });
    }
    for (const r of pages) {
      if (r.payload.resolved === false && typeof r.payload.incident_key === "string" && r.payload.incident_key.startsWith("route|") && !keys.has(r.payload.incident_key)) {
        await this.d.store.update(E.page, r.id, { ...r.payload, resolved: true });
        if (isObj(r.payload.alarm)) await this.d.raiseAlarm({ ...(r.payload.alarm as Record<string, unknown>), status: "resolved" } as never).catch(() => undefined);
      }
    }
    return ok({ incidents });
  }
  async vendorEscalate(a: Actor, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, NOC_MANAGE)) return forbid("Vendor escalation");
    const to = (Array.isArray(b.to) ? b.to.map(String) : []).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (!to.length || !clean(b.subject, 200) || !clean(b.text, 6000)) return bad("Give the vendor e-mail address, a subject and the message.");
    const r = await this.d.sendMail(to, clean(b.subject, 200), clean(b.text, 6000));
    await this.kit.audit(a, "vendor.escalate", { to, ok: r.ok, vendor: clean(b.vendor_id, 64) });
    return r.ok ? ok({ sent: true }) : bad(r.message, 502);
  }

  /* ================================ message trace ================================ */
  async trace(a: Actor, q: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Message trace");
    const secret = this.kit.secret();
    if (!secret) return bad("TRAFFIC_HASH_SECRET is not set (16+ characters).", 503);
    const keep = (await this.kit.settings()).trace_keep_days;
    const from = isDay(q.from) ? q.from : new Date(this.d.now().getTime() - keep * 86400000).toISOString().slice(0, 10);
    const to = isDay(q.to) ? q.to : this.nowDay();
    const entries: TraceEntry[] = [];
    for (const r of await this.d.store.records(E.trace)) { const day = clean(r.payload.day, 10); if (day >= from && day <= to) entries.push(...((r.payload.entries as TraceEntry[] | undefined) ?? [])); }
    try {
      const found = traceLookup(entries, { msg_id: clean(q.msg_id, 120), number: clean(q.number, 40), client_id: clean(q.client_id, 64) || undefined, secret });
      const digits = normalizeMsisdn(q.number);
      await this.kit.audit(a, "trace.lookup", { by: clean(q.msg_id, 120) ? "message id" : "number", number: digits ? maskMsisdn(digits) : undefined, found: found.length });
      return ok({ from, to, keep_days: keep, results: found, note: found.length ? "" : `Nothing found in the last ${keep} days. Message details are kept for ${keep} days only. Check the number format and the date.` });
    } catch (err) { return bad(err instanceof Error ? err.message : "Could not search."); }
  }
  /** What a customer may see about their own traffic (staff preview: customer sign-in is not part of this module). */
  async portalView(a: Actor, clientId: string): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Portal preview");
    const to = this.nowDay();
    const from = new Date(this.d.now().getTime() - 29 * 86400000).toISOString().slice(0, 10);
    const mine = (await this.money.loadBuckets(from, to)).filter((b) => b.client_id === clientId);
    const days = new Map<string, { day: string; submitted: number; delivered: number }>();
    for (const b of mine) { const x = days.get(dayOf(b.hour)) ?? { day: dayOf(b.hour), submitted: 0, delivered: 0 }; x.submitted += b.submitted; x.delivered += b.delivered; days.set(x.day, x); }
    const invoices = ((await this.d.store.records(E.invoice)).map((r) => ({ id: r.id, inv: r.payload as unknown as Invoice })).filter((x) => x.inv.client_id === clientId && x.inv.status === "issued"));
    const w = await this.wallRows();
    return ok({ client_id: clientId, from, to, daily: [...days.values()].sort((x, y) => (x.day < y.day ? -1 : 1)), invoices: invoices.map((x) => ({ id: x.id, number: x.inv.number, total: x.inv.total, currency: x.inv.currency, outstanding: outstanding(x.inv), state: stateOf(x.inv, this.d.now()), due_at: x.inv.due_at })), service_status: w.rows.some((r) => r.status === "crit") ? "degraded" : "operational" });
  }

  /* ================================ on call and paging ================================ */
  async rotaNow(a: Actor): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("On call");
    const st = await this.kit.settings();
    const now = resolveOnCall(st.rota, this.d.now());
    const names = new Map((await this.d.members()).map((m) => [m.id, m.name] as const));
    return ok({ ...now, primary_name: now.primary ? names.get(now.primary) ?? `#${now.primary}` : null, secondary_name: now.secondary ? names.get(now.secondary) ?? `#${now.secondary}` : null, rota: st.rota, chain: st.chain });
  }
  async pageCreate(a: Actor, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, NOC_MANAGE)) return forbid("Paging");
    const sev = b.severity === "P2" ? "P2" : "P1";
    const page = newPage(this.d.newId(), clean(b.incident_key, 200) || `manual|${this.d.newId()}`, sev, clean(b.message, 300) || "Incident", this.d.now());
    const rec = await this.d.store.create(E.page, { ...page, alarm: isObj(b.alarm) ? b.alarm : null } as unknown as Record<string, unknown>);
    await this.kit.audit(a, "page.create", { id: rec.id, key: page.incident_key, severity: sev });
    const out = await this.pageTick();
    return ok({ id: rec.id, page: page, sent: out.sent }, 201);
  }
  async pageList(a: Actor): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Paging");
    const rows = (await this.d.store.records(E.page)).map((r) => ({ ...(r.payload as unknown as Page), ref: (r.payload as unknown as Page).id, id: r.id, ack_minutes: ackMinutes(r.payload as unknown as Page) })).sort((x, y) => y.id - x.id).slice(0, 100);
    const acked = rows.filter((r) => r.ack_minutes !== null).map((r) => r.ack_minutes as number);
    return ok({ pages: rows, mtta_minutes: acked.length ? Math.round((acked.reduce((s, x) => s + x, 0) / acked.length) * 10) / 10 : null });
  }
  async pageAck(a: Actor, id: number): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Paging");
    const rec = await this.d.store.one(E.page, id);
    if (!rec) return bad("Not found", 404);
    const next = ackPage(rec.payload as unknown as Page, a.id, this.d.now());
    await this.d.store.update(E.page, id, { ...rec.payload, ...next } as unknown as Record<string, unknown>);
    await this.kit.audit(a, "page.ack", { id, minutes: ackMinutes(next) });
    return ok({ id, acked_by: a.id, ack_minutes: ackMinutes(next) });
  }
  /** Moves every open page along its escalation chain. Called every minute by the server timer and after a page is created. */
  async pageTick(): Promise<{ sent: number }> {
    const st = await this.kit.settings();
    const members = await this.d.members();
    const phone = (id: number) => members.find((m) => m.id === id)?.phone ?? null;
    const dir = { managers: members.filter((m) => ["admin", "manager", "super_admin"].includes(m.role)).map((m) => m.id).slice(0, 5), directors: members.filter((m) => ["director", "ceo"].includes(m.role)).map((m) => m.id).slice(0, 5) };
    let sent = 0;
    for (const rec of await this.d.store.records(E.page)) {
      const page = rec.payload as unknown as Page;
      if (page.acked_by !== null || page.resolved) continue;
      const r = advancePage(page, st.chain, st.rota, dir, this.d.now());
      if (!r.actions.length && r.page.steps_done.length === page.steps_done.length) continue;
      const log = [...page.log];
      for (const act of r.actions) {
        const result = await deliver(act, phone, this.d.adapters(), (mid, text) => this.d.notifyApp(mid, `[${page.severity}] page`, text));
        log.push({ at: this.d.now().toISOString(), step: act.step, member_id: act.member_id, channel: act.channel, result });
        sent++;
      }
      await this.d.store.update(E.page, rec.id, { ...rec.payload, ...r.page, log: log.slice(-100) });
    }
    return { sent };
  }

  /* ================================ cockpit and board pack ================================ */
  private async cockpitModel(q: { from?: string; to?: string }) {
    const to = isDay(q.to) ? q.to : new Date(this.d.now().getTime() - 86400000).toISOString().slice(0, 10);
    const from = isDay(q.from) ? q.from : new Date(Date.parse(`${to}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
    if (daysBetween(from, to).length > 93) throw new Error("Choose at most 93 days.");
    const { ws } = await this.kit.workspace();
    const st = await this.kit.settings();
    const span = daysBetween(from, to).length;
    const back = new Date(Date.parse(`${from}T00:00:00Z`) - Math.max(span, 56) * 86400000).toISOString().slice(0, 10);
    const hist = (await this.d.store.records(E.history))[0]?.payload.entries as RateEntry[] | undefined;
    const ctx: Ctx = { profiles: ws.profiles, clientRates: ws.client_rates, vendorRates: ws.vendor_rates, schedule: hist ?? [], billOn: st.bill_on, vendorBillsOn: st.vendor_bills_on };
    const cut = this.hourCutoff(24 * 7);
    const stats = vendorStats(await this.money.loadBuckets(cut.slice(0, 10), undefined), (b) => b.hour >= cut);
    const invoices = (await this.d.store.records(E.invoice)).map((r) => r.payload as unknown as Invoice);
    const fraud = (await this.d.store.records(E.fraud)).filter((r) => r.payload.status === "open" || r.payload.status === "proposed").map((r) => r.payload as unknown as FraudAlert);
    const model = buildCockpit({ buckets: await this.money.loadBuckets(back, to), ctx, from, to, now: this.d.now(), invoices, positions: await this.money.creditPositions(), fraud, vendors: scorecards(ws, stats, await this.probes(), st.quality), approvalsPending: await this.money.pendingApprovalCount() });
    return { model, currency: ws.settings.base_currency, st };
  }
  async cockpit(a: Actor, q: { from?: string; to?: string }): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("The cockpit");
    try { const c = await this.cockpitModel(q); return ok({ currency: c.currency, ...c.model }); } catch (err) { return bad(err instanceof Error ? err.message : "Could not build the cockpit."); }
  }
  async boardPack(a: Actor, q: { from?: string; to?: string }): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("The board pack");
    try {
      const c = await this.cockpitModel(q);
      return { status: 200, file: { name: `board-pack-${c.model.period.from}-to-${c.model.period.to}.pdf`, type: "application/pdf", data: boardPackPdf(c.model, c.currency, c.st.seller.name, this.d.now()) } };
    } catch (err) { return bad(err instanceof Error ? err.message : "Could not build the board pack."); }
  }
  async boardPackSend(a: Actor | "scheduler"): Promise<Res> {
    const actor = a === "scheduler" ? SYSTEM : a;
    if (!allowed(actor, FIN_MANAGE)) return forbid("Sending the board pack");
    const c = await this.cockpitModel({});
    if (!c.st.board_pack_to.length) return bad("Add the board pack recipients in the settings first.");
    const r = await this.d.sendMail(c.st.board_pack_to, `${c.st.seller.name} weekly board pack ${c.model.period.from} to ${c.model.period.to}`, `${boardPackText(c.model, c.currency, c.st.seller.name)}\n\nThe full PDF is in the app: Traffic & Money > Cockpit > Board pack.`);
    await this.kit.audit(actor, "boardpack.send", { to: c.st.board_pack_to, ok: r.ok });
    return r.ok ? ok({ sent: true, to: c.st.board_pack_to }) : bad(r.message, 502);
  }

  /* ================================ audit and backup ================================ */
  async auditList(a: Actor, q: { limit?: number }): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("The audit trail");
    const all = (await this.d.store.records(E.audit)).map((r) => r.payload as unknown as AuditEntry).sort((x, y) => y.seq - x.seq);
    return ok({ total: all.length, entries: all.slice(0, Math.min(500, Math.max(1, Number(q.limit) || 100))) });
  }
  async auditVerify(a: Actor): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("The audit trail");
    return ok(verifyChain((await this.d.store.records(E.audit)).map((r) => r.payload as unknown as AuditEntry)));
  }
}

export type { TrafficBucket, ApprovalRequest };
void inRange; void hashWith;
