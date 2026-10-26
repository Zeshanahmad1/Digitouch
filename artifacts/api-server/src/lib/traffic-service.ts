/**
 * Traffic & Money service (Phase 1 + 4): CDR/DLR import, invoices, payments, credit control, reconciliation, rate notices, approvals.
 * Every method takes the signed-in person (actor) and returns { status, body } or a file, so the Express layer stays thin and everything can be tested
 * with an in-memory store. Roles: see FIN_VIEW / FIN_MANAGE / NOC_MANAGE in traffic-store.ts.
 */
import { createHash } from "node:crypto";
import { readCsv, readUpload } from "./xlsx-read";
import { aggregate, bucketKey, daysBetween, inRange, isDay, mergeInto, parseCdrRows, rollup, stripTransient, suggestCdrMapping, dayOf } from "./traffic-core";
import type { CdrField, GroupKey, TrafficBucket, TrafficRecord } from "./traffic-core";
import { toTraceEntries } from "./noc-traffic";
import type { TraceEntry } from "./noc-traffic";
import { DEFAULT_TERMS, addCreditNote, addPayment, agingReport, allocatePayment, buildInvoice, creditPosition, invoiceCsv, issueInvoice, leakageReport, nextInvoiceNumber, outstanding, planCreditActions, stateOf, voidInvoice } from "./traffic-billing";
import type { CreditPosition, CreditTerms, Invoice, RateEntry } from "./traffic-billing";
import { invoicePdf } from "./invoice-pdf";
import { createDispute, disputeEmail, marginGuard, mergeHistory, moveDispute, parseVendorInvoice, pendingChanges, planRateChange, reconcile, syncHistory } from "./vendor-recon";
import type { Dispute, DisputeStatus, ReconReport } from "./vendor-recon";
import { APPROVAL_KINDS, canDecide, cancel as cancelApproval, createRequest, decide, settle } from "./approvals";
import type { Actor, ApprovalKind, ApprovalRequest } from "./approvals";
import { E, FIN_MANAGE, FIN_VIEW, NOC_MANAGE, NOC_VIEW, Kit, allowed, bad, clean, forbid, isObj, ok, sanitizeSettings } from "./traffic-store";
import type { Deps, Res, StoredLike } from "./traffic-store";
import { round2 } from "./billing-core";
import { scrubPii } from "./traffic-hardening";

const TRACE_CHUNK = 1000;
const TRACE_MAX_PER_IMPORT = 100000;
const num = (v: unknown): number | null => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const idOf = (v: unknown): number => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : 0; };
const money = (n: number) => n.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export class MoneyService {
  readonly kit: Kit;
  readonly d: Deps;
  constructor(d: Deps) { this.d = d; this.kit = new Kit(d); }
  private today(): string { return this.d.now().toISOString().slice(0, 10); }
  private actorOf(a: Actor): Actor { return a; }

  /* ================================ traffic data ================================ */
  async loadBuckets(from?: string, to?: string): Promise<TrafficBucket[]> {
    const out: TrafficBucket[] = [];
    for (const r of await this.d.store.records(E.day)) {
      const day = clean(r.payload.day, 10);
      if ((from && day < from) || (to && day > to)) continue;
      out.push(...((r.payload.buckets as TrafficBucket[] | undefined) ?? []));
    }
    return out;
  }

  private async saveBuckets(incoming: TrafficBucket[], mode: "add" | "replace"): Promise<string[]> {
    const byDay = new Map<string, TrafficBucket[]>();
    for (const b of incoming) byDay.set(dayOf(b.hour), [...(byDay.get(dayOf(b.hour)) ?? []), b]);
    const existing = new Map((await this.d.store.records(E.day)).map((r) => [clean(r.payload.day, 10), r] as const));
    for (const [day, list] of byDay) {
      const rec = existing.get(day);
      const cur = (rec?.payload.buckets as TrafficBucket[] | undefined) ?? [];
      const keys = new Set(list.map(bucketKey));
      const merged = mode === "replace" ? [...cur.filter((b) => !keys.has(bucketKey(b))), ...list] : mergeInto(cur, list);
      const payload = { day, buckets: merged };
      if (rec) await this.d.store.update(E.day, rec.id, payload); else await this.d.store.create(E.day, payload);
    }
    return [...byDay.keys()].sort();
  }

  private async saveTrace(entries: TraceEntry[]): Promise<void> {
    const byDay = new Map<string, TraceEntry[]>();
    for (const e of entries) byDay.set(e.ts.slice(0, 10), [...(byDay.get(e.ts.slice(0, 10)) ?? []), e]);
    const recs = await this.d.store.records(E.trace);
    for (const [day, list] of byDay) {
      const chunks = recs.filter((r) => r.payload.day === day).sort((a, b) => Number(a.payload.chunk) - Number(b.payload.chunk));
      let queue = [...list];
      const last = chunks[chunks.length - 1];
      if (last) {
        const have = (last.payload.entries as TraceEntry[]).length;
        if (have < TRACE_CHUNK) { const take = queue.splice(0, TRACE_CHUNK - have); await this.d.store.update(E.trace, last.id, { ...last.payload, entries: [...(last.payload.entries as TraceEntry[]), ...take] }); }
      }
      let n = last ? Number(last.payload.chunk) + 1 : 0;
      while (queue.length) { await this.d.store.create(E.trace, { day, chunk: n++, entries: queue.splice(0, TRACE_CHUNK) }); }
    }
  }

  /** Removes trace chunks older than the keep period (messages are only kept long enough to answer support questions). */
  async purge(): Promise<{ removed: number }> {
    const keep = (await this.kit.settings()).trace_keep_days;
    const cutoff = new Date(this.d.now().getTime() - keep * 86400000).toISOString().slice(0, 10);
    let removed = 0;
    for (const r of await this.d.store.records(E.trace)) if (clean(r.payload.day, 10) < cutoff && (await this.d.store.remove(E.trace, r.id))) removed++;
    return { removed };
  }

  private rowsOf(i: { text?: unknown; data_base64?: unknown; filename?: unknown }): string[][] {
    const book = typeof i.data_base64 === "string" && i.data_base64 !== "" ? readUpload(clean(i.filename) || "upload.csv", Buffer.from(i.data_base64, "base64")) : readCsv(String(i.text ?? ""));
    return book.sheets[0].rows.map((r) => r.map((c) => String(c.value ?? "")));
  }

  async importCdr(a: Actor, i: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, NOC_MANAGE)) return forbid("Traffic import");
    const secret = this.kit.secret();
    if (!secret) return bad("Set TRAFFIC_HASH_SECRET (16+ characters) in the server settings first. It protects phone numbers in the traffic data.", 503);
    let rows: string[][];
    try { rows = this.rowsOf(i); } catch (err) { return bad(err instanceof Error ? err.message : "The file could not be read."); }
    if (rows.length < 2) return bad("The file has no data rows.");
    const mapping = Array.isArray(i.mapping) ? (i.mapping.map(String) as CdrField[]) : undefined;
    let parsed;
    try {
      parsed = parseCdrRows(rows, { secret, defaultClient: clean(i.default_client, 64) || undefined, defaultVendor: clean(i.default_vendor, 64) || undefined, tzOffsetHours: num(i.tz_offset_hours) ?? 0 }, mapping);
    } catch (err) {
      return { status: 422, body: { error: err instanceof Error ? err.message : "The file could not be read.", suggested_mapping: suggestCdrMapping(rows[0]), headers: rows[0] } };
    }
    const summary = { rows_read: parsed.rowsRead, accepted: parsed.records.length, rejected: parsed.errors.length, errors: parsed.errors.slice(0, 20), mapping: parsed.mapping, headers: rows[0] };
    if (i.dry_run === true) return ok({ dry_run: true, ...summary, preview: stripTransient(parsed.records.slice(0, 5)) });
    if (parsed.records.length === 0) return { status: 422, body: { error: "No row could be read.", ...summary } };
    const hash = createHash("sha256").update(JSON.stringify(rows)).digest("hex");
    const imports = await this.d.store.records(E.imports);
    const dup = imports.find((r) => r.payload.file_hash === hash);
    if (dup && i.force !== true) return { status: 409, body: { error: `This exact file was already imported on ${clean(dup.payload.at, 10)}. Importing it again would count the traffic twice. Choose "replace" mode to correct data, or force.`, duplicate: true } };
    await this.syncRateHistory();
    const buckets = aggregate(parsed.records);
    const mode = i.mode === "replace" ? "replace" : "add";
    const days = await this.kit.serial(async () => this.saveBuckets(buckets, mode));
    await this.saveTrace(toTraceEntries(stripTransient(parsed.records.slice(0, TRACE_MAX_PER_IMPORT))));
    await this.d.store.create(E.imports, { file_hash: hash, name: clean(i.filename, 120), source: "file", rows: parsed.rowsRead, accepted: parsed.records.length, buckets: buckets.length, from: days[0], to: days[days.length - 1], by: a.name, at: this.d.now().toISOString(), mode });
    await this.purge();
    await this.kit.audit(a, "traffic.import", { file: clean(i.filename, 120), accepted: parsed.records.length, days: days.length, mode });
    return ok({ ...summary, buckets: buckets.length, days, mode }, 201);
  }

  /** Gateway feed (token): { batch_id, records: [{ts, client, vendor, mcc_mnc, parts, status, latency_ms, msg_id, dest, sender, err}] }. A repeated batch_id is acknowledged, not counted twice. */
  async ingestBatch(body: unknown): Promise<Res> {
    const secret = this.kit.secret();
    if (!secret) return bad("TRAFFIC_HASH_SECRET is not set (16+ characters).", 503);
    const b = isObj(body) ? body : {};
    const batch = clean(b.batch_id, 80);
    if (!batch) return bad("batch_id is required so a retry is never counted twice.");
    const list = Array.isArray(b.records) ? b.records.filter(isObj).slice(0, 3000) : [];
    if (!list.length) return bad("Send { batch_id, records: [...] } with at least one record.");
    const imports = await this.d.store.records(E.imports);
    if (imports.some((r) => r.payload.batch_id === batch)) return ok({ duplicate: true, accepted: 0 });
    const head = ["time", "client", "vendor", "mccmnc", "parts", "status", "error", "latency_ms", "message_id", "destination", "sender"];
    const rows = [head, ...list.map((r) => [r.ts, r.client ?? r.client_id, r.vendor ?? r.vendor_id, r.mcc_mnc, r.parts ?? 1, r.status, r.err ?? "", r.latency_ms ?? "", r.msg_id ?? "", r.dest ?? "", r.sender ?? ""].map((x) => String(x ?? "")))];
    let parsed;
    try { parsed = parseCdrRows(rows, { secret }); } catch (err) { return bad(err instanceof Error ? err.message : "Could not read the batch."); }
    if (!parsed.records.length) return { status: 422, body: { error: "No record could be read.", errors: parsed.errors.slice(0, 10) } };
    const buckets = aggregate(parsed.records);
    const days = await this.kit.serial(async () => this.saveBuckets(buckets, "add"));
    await this.saveTrace(toTraceEntries(stripTransient(parsed.records)));
    await this.d.store.create(E.imports, { batch_id: batch, source: "gateway", rows: list.length, accepted: parsed.records.length, buckets: buckets.length, from: days[0], to: days[days.length - 1], by: "gateway", at: this.d.now().toISOString() });
    return ok({ accepted: parsed.records.length, rejected: parsed.errors.length, errors: parsed.errors.slice(0, 10) }, 202);
  }

  async importsList(a: Actor): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Traffic");
    return ok({ imports: (await this.d.store.records(E.imports)).slice(0, 50).map((r) => ({ id: r.id, ...r.payload, file_hash: undefined })) });
  }

  async summary(a: Actor, q: { from?: string; to?: string; group_by?: string }): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Traffic");
    const to = isDay(q.to) ? q.to : this.today();
    const from = isDay(q.from) ? q.from : new Date(Date.parse(`${to}T00:00:00Z`) - 6 * 86400000).toISOString().slice(0, 10);
    if (daysBetween(from, to).length > 366) return bad("Choose at most one year.");
    const keys = (clean(q.group_by, 60) || "day").split(",").filter((k): k is GroupKey => ["day", "hour", "client", "vendor", "mcc", "country"].includes(k)).slice(0, 3);
    const buckets = (await this.loadBuckets(from, to)).filter((b) => inRange(b.hour, from, to));
    return ok({ from, to, group_by: keys, rows: rollup(buckets, keys.length ? keys : ["day"]).slice(0, 2000) });
  }

  /* ================================ invoices ================================ */
  private async clientPrefs(clientId: string): Promise<{ terms: CreditTerms; billing: { address: string[]; vat_no: string; email: string; currency: string; reverse_charge: boolean }; rec?: StoredLike }> {
    const rec = (await this.d.store.records(E.client)).find((r) => r.payload.client_id === clientId);
    const t = isObj(rec?.payload.terms) ? (rec!.payload.terms as Record<string, unknown>) : {};
    const bl = isObj(rec?.payload.billing) ? (rec!.payload.billing as Record<string, unknown>) : {};
    const terms: CreditTerms = {
      ...DEFAULT_TERMS(clientId), mode: t.mode === "prepaid" ? "prepaid" : "postpaid", limit: Math.max(0, num(t.limit) ?? 0), auto_suspend: t.auto_suspend === true,
      overdue_suspend_days: Math.max(0, num(t.overdue_suspend_days) ?? 0), warn_pcts: Array.isArray(t.warn_pcts) ? t.warn_pcts.map(Number).filter((x) => x > 0 && x < 100).slice(0, 4) : [80, 90],
    };
    return { terms, rec, billing: { address: Array.isArray(bl.address) ? bl.address.map((x) => clean(x, 100)).slice(0, 6) : [], vat_no: clean(bl.vat_no, 40), email: clean(bl.email, 120), currency: clean(bl.currency, 3).toUpperCase(), reverse_charge: bl.reverse_charge === true } };
  }
  private async saveClient(clientId: string, terms: CreditTerms, billing: Record<string, unknown>): Promise<void> {
    const rec = (await this.d.store.records(E.client)).find((r) => r.payload.client_id === clientId);
    const payload = { client_id: clientId, terms, billing };
    if (rec) await this.d.store.update(E.client, rec.id, payload); else await this.d.store.create(E.client, payload);
  }
  private async rateHistory(): Promise<RateEntry[]> { const r = await this.kit.single(E.history); return (r?.payload.entries as RateEntry[] | undefined) ?? []; }
  private async saveHistory(entries: RateEntry[]): Promise<void> { await this.kit.saveSingle(E.history, { entries }); }
  /** Brings the price history in line with the deployed rates (see syncHistory) and saves it when something changed. */
  async syncRateHistory(): Promise<RateEntry[]> {
    const { ws } = await this.kit.workspace();
    const cur = await this.rateHistory();
    const add = syncHistory(ws.client_rates, cur, this.today());
    if (!add.length) return cur;
    const next = mergeHistory(cur, add);
    await this.saveHistory(next);
    return next;
  }

  private async allInvoices(): Promise<Array<{ id: number; inv: Invoice }>> {
    return (await this.d.store.records(E.invoice)).map((r) => ({ id: r.id, inv: r.payload as unknown as Invoice }));
  }

  async clientGet(a: Actor, clientId: string): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Billing");
    const p = await this.clientPrefs(clientId);
    return ok({ client_id: clientId, terms: p.terms, billing: p.billing });
  }

  /** Billing details (address, VAT no., currency) change freely; credit terms go through approval when the limit is raised. */
  async clientSet(a: Actor, clientId: string, body: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Changing client billing settings");
    const { ws } = await this.kit.workspace();
    if (!ws.profiles.some((p) => p.carrier_id === clientId && p.entity_type !== "VENDOR")) return bad("Unknown client.", 404);
    const cur = await this.clientPrefs(clientId);
    const bl = isObj(body.billing) ? body.billing : {};
    const billing = { address: Array.isArray(bl.address) ? bl.address.map((x) => clean(x, 100)).slice(0, 6) : cur.billing.address, vat_no: bl.vat_no !== undefined ? clean(bl.vat_no, 40) : cur.billing.vat_no, email: bl.email !== undefined ? clean(bl.email, 120) : cur.billing.email, currency: bl.currency !== undefined ? clean(bl.currency, 3).toUpperCase() : cur.billing.currency, reverse_charge: typeof bl.reverse_charge === "boolean" ? bl.reverse_charge : cur.billing.reverse_charge };
    let terms = cur.terms;
    let approval: ApprovalRequest | undefined;
    if (isObj(body.terms)) {
      const t = body.terms;
      const next: CreditTerms = { ...cur.terms, mode: t.mode === "prepaid" ? "prepaid" : t.mode === "postpaid" ? "postpaid" : cur.terms.mode, limit: t.limit !== undefined ? Math.max(0, num(t.limit) ?? cur.terms.limit) : cur.terms.limit, auto_suspend: typeof t.auto_suspend === "boolean" ? t.auto_suspend : cur.terms.auto_suspend, overdue_suspend_days: t.overdue_suspend_days !== undefined ? Math.max(0, num(t.overdue_suspend_days) ?? 0) : cur.terms.overdue_suspend_days, warn_pcts: Array.isArray(t.warn_pcts) ? t.warn_pcts.map(Number).filter((x) => x > 0 && x < 100).slice(0, 4) : cur.terms.warn_pcts };
      if (next.limit > cur.terms.limit) {
        const r = await this.approvalCreate(a, { kind: "credit_change", title: `Credit limit for ${clientId}: ${money(cur.terms.limit)} to ${money(next.limit)}`, payload: { client_id: clientId, old_limit: cur.terms.limit, new_limit: next.limit, terms: next } });
        if (r.status >= 400) return r;
        approval = (r.body as { request: ApprovalRequest }).request;
        terms = { ...next, limit: cur.terms.limit }; // the other changes apply now, the higher limit waits for the second person
      } else terms = next;
    }
    await this.saveClient(clientId, terms, billing);
    await this.kit.audit(a, "client.settings", { client_id: clientId, terms, approval_pending: approval?.id ?? null });
    return ok({ client_id: clientId, terms, billing, approval: approval ?? null });
  }

  async invoiceGenerate(a: Actor, body: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Creating invoices");
    const clientId = clean(body.client_id, 64), from = body.from, to = body.to;
    if (!isDay(from) || !isDay(to) || from > to) return bad("Choose a valid period (from and to dates).");
    if (daysBetween(from, to).length > 93) return bad("An invoice covers at most 93 days.");
    const { ws } = await this.kit.workspace();
    const client = ws.profiles.find((p) => p.carrier_id === clientId && p.entity_type !== "VENDOR");
    if (!client) return bad("Unknown client.", 404);
    const st = await this.kit.settings();
    await this.syncRateHistory();
    const prefs = await this.clientPrefs(clientId);
    const currency = clean(body.currency, 3).toUpperCase() || prefs.billing.currency || ws.settings.base_currency;
    return this.kit.serial(async () => {
      const all = await this.allInvoices();
      const clash = all.find((x) => x.inv.client_id === clientId && x.inv.status !== "void" && x.inv.period_from <= to && x.inv.period_to >= from);
      if (clash && body.allow_overlap !== true) return { status: 409, body: { error: `Invoice ${clash.inv.number} already covers ${clash.inv.period_from} to ${clash.inv.period_to} for this client. Void it first, or choose another period.` } } as Res;
      let inv: Invoice;
      try {
        inv = buildInvoice({
          client, buckets: await this.loadBuckets(from, to), rates: ws.client_rates, schedule: await this.rateHistory(), from, to, billOn: body.bill_on === "submitted" ? "submitted" : body.bill_on === "delivered" ? "delivered" : st.bill_on,
          baseCurrency: ws.settings.base_currency, currency, fx: num(body.fx) ?? undefined, vatPct: num(body.vat_pct) ?? st.vat_pct, reverseCharge: typeof body.reverse_charge === "boolean" ? body.reverse_charge : prefs.billing.reverse_charge,
          number: nextInvoiceNumber(all.map((x) => x.inv.number), this.d.now().getUTCFullYear()), now: this.d.now(), dueDays: st.due_days, createdBy: a.name,
        });
      } catch (err) { return bad(err instanceof Error ? err.message : "Could not build the invoice.") ; }
      const rec = await this.d.store.create(E.invoice, inv as unknown as Record<string, unknown>);
      await this.kit.audit(a, "invoice.generate", { id: rec.id, number: inv.number, client_id: clientId, total: inv.total, currency: inv.currency });
      return ok({ id: rec.id, invoice: inv }, 201);
    });
  }

  private invoiceRow(id: number, inv: Invoice) {
    return { id, number: inv.number, client_id: inv.client_id, client_name: inv.client_name, period_from: inv.period_from, period_to: inv.period_to, currency: inv.currency, total: inv.total, outstanding: outstanding(inv), state: stateOf(inv, this.d.now()), due_at: inv.due_at, issued_at: inv.issued_at, warnings: inv.warnings.length };
  }
  async invoiceList(a: Actor, q: { client_id?: string; state?: string }): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Billing");
    let rows = (await this.allInvoices()).map((x) => this.invoiceRow(x.id, x.inv));
    if (q.client_id) rows = rows.filter((r) => r.client_id === q.client_id);
    if (q.state) rows = rows.filter((r) => r.state === q.state);
    return ok({ invoices: rows.sort((x, y) => y.id - x.id).slice(0, 500) });
  }
  private async inv(id: number): Promise<{ rec: StoredLike; inv: Invoice } | null> {
    const rec = await this.d.store.one(E.invoice, id);
    return rec ? { rec, inv: rec.payload as unknown as Invoice } : null;
  }
  async invoiceGet(a: Actor, id: number): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Billing");
    const x = await this.inv(id);
    return x ? ok({ id, invoice: x.inv, state: stateOf(x.inv, this.d.now()), outstanding: outstanding(x.inv) }) : bad("Not found", 404);
  }
  private async mutate(a: Actor, id: number, action: string, fn: (inv: Invoice) => Invoice, detail: Record<string, unknown> = {}): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Changing invoices");
    return this.kit.serial(async () => {
      const x = await this.inv(id);
      if (!x) return bad("Not found", 404);
      let next: Invoice;
      try { next = fn(x.inv); } catch (err) { return bad(err instanceof Error ? err.message : "Not allowed."); }
      await this.d.store.update(E.invoice, id, next as unknown as Record<string, unknown>);
      await this.kit.audit(a, action, { id, number: next.number, ...detail });
      return ok({ id, invoice: next, state: stateOf(next, this.d.now()), outstanding: outstanding(next) });
    });
  }
  async invoiceIssue(a: Actor, id: number): Promise<Res> {
    const dueDays = (await this.kit.settings()).due_days;
    return this.mutate(a, id, "invoice.issue", (inv) => issueInvoice(inv, this.d.now(), dueDays));
  }
  invoicePay(a: Actor, id: number, b: Record<string, unknown>): Promise<Res> {
    const amount = num(b.amount) ?? 0;
    return this.mutate(a, id, "invoice.payment", (inv) => addPayment(inv, { amount, date: isDay(b.date) ? b.date : this.today(), ref: clean(b.ref, 80), by: a.name, id: this.d.newId() }), { amount });
  }
  invoiceCredit(a: Actor, id: number, b: Record<string, unknown>): Promise<Res> {
    const amount = num(b.amount) ?? 0;
    return this.mutate(a, id, "invoice.credit_note", (inv) => addCreditNote(inv, { amount, date: isDay(b.date) ? b.date : this.today(), reason: clean(b.reason, 200), by: a.name, id: this.d.newId() }), { amount });
  }
  /** A draft is voided at once; an issued invoice needs a second person (four-eyes). */
  async invoiceVoid(a: Actor, id: number): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Voiding invoices");
    const x = await this.inv(id);
    if (!x) return bad("Not found", 404);
    if (x.inv.status === "draft") return this.mutate(a, id, "invoice.void", voidInvoice);
    if (x.inv.status === "void") return ok({ id, invoice: x.inv });
    const r = await this.approvalCreate(a, { kind: "invoice_void", title: `Void invoice ${x.inv.number} (${x.inv.currency} ${money(x.inv.total)})`, payload: { invoice_id: id, number: x.inv.number } });
    return r.status >= 400 ? r : { status: 202, body: r.body };
  }
  async invoiceFile(a: Actor, id: number, kind: "pdf" | "csv"): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Billing");
    const x = await this.inv(id);
    if (!x) return bad("Not found", 404);
    const st = await this.kit.settings();
    const prefs = await this.clientPrefs(x.inv.client_id);
    const safe = x.inv.number.replace(/[^A-Za-z0-9_-]/g, "");
    if (kind === "csv") return { status: 200, file: { name: `${safe}.csv`, type: "text/csv; charset=utf-8", data: Buffer.from(invoiceCsv(x.inv), "utf8") } };
    return { status: 200, file: { name: `${safe}.pdf`, type: "application/pdf", data: invoicePdf(x.inv, st.seller, { address: prefs.billing.address, vat_no: prefs.billing.vat_no }, this.d.now()) } };
  }
  async invoiceSend(a: Actor, id: number, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Sending invoices");
    const x = await this.inv(id);
    if (!x) return bad("Not found", 404);
    if (x.inv.status !== "issued") return bad("Issue the invoice before sending it.");
    const prefs = await this.clientPrefs(x.inv.client_id);
    const to = (Array.isArray(b.to) ? b.to.map(String) : [prefs.billing.email]).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (!to.length) return bad("No valid e-mail address. Add one in the client's billing details.");
    const text = [`Dear ${x.inv.client_name},`, "", `Please find invoice ${x.inv.number} for ${x.inv.period_from} to ${x.inv.period_to}: ${x.inv.currency} ${money(x.inv.total)}, due ${x.inv.due_at}.`, "Download it from the portal or ask us for the PDF.", "", "Regards,", (await this.kit.settings()).seller.name].join("\n");
    const r = await this.d.sendMail(to, `Invoice ${x.inv.number}`, text);
    await this.kit.audit(a, "invoice.send", { id, number: x.inv.number, to, ok: r.ok });
    return r.ok ? ok({ sent: true, to }) : bad(r.message, 502);
  }
  async invoiceAging(a: Actor): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Billing");
    return ok(agingReport((await this.allInvoices()).map((x) => x.inv), this.d.now()));
  }
  async paymentAllocate(a: Actor, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Recording payments");
    const clientId = clean(b.client_id, 64), amount = num(b.amount) ?? 0, cur = clean(b.currency, 3).toUpperCase();
    if (!clientId || !(amount > 0)) return bad("Give the client and an amount above zero.");
    return this.kit.serial(async () => {
      const mine = (await this.allInvoices()).filter((x) => x.inv.client_id === clientId && x.inv.status === "issued" && outstanding(x.inv) > 0 && (!cur || x.inv.currency === cur));
      if (new Set(mine.map((x) => x.inv.currency)).size > 1) return bad("This client has open invoices in more than one currency. Choose the currency.");
      const plan = allocatePayment(mine.map((x) => x.inv), amount);
      const date = isDay(b.date) ? b.date : this.today();
      for (const al of plan.allocations) {
        const x = mine.find((m) => m.inv.number === al.number)!;
        await this.d.store.update(E.invoice, x.id, addPayment(x.inv, { amount: al.amount, date, ref: clean(b.ref, 80), by: a.name, id: this.d.newId() }) as unknown as Record<string, unknown>);
      }
      let toWallet = 0;
      const base = (await this.kit.workspace()).ws;
      if (plan.unallocated > 0 && (mine[0]?.inv.currency ?? base.settings.base_currency) === base.settings.base_currency) {
        toWallet = plan.unallocated;
        await this.kit.saveWorkspace({ ...base, profiles: base.profiles.map((p) => (p.carrier_id === clientId ? { ...p, wallet_balance: round2(p.wallet_balance + toWallet) } : p)) });
      }
      await this.kit.audit(a, "payment.allocate", { client_id: clientId, amount, allocations: plan.allocations, to_wallet: toWallet });
      return ok({ allocations: plan.allocations, unallocated: plan.unallocated, added_to_wallet: toWallet });
    });
  }

  /* ================================ credit control ================================ */
  async creditPositions(): Promise<CreditPosition[]> {
    const { ws } = await this.kit.workspace();
    const now = this.d.now();
    const today = this.today();
    const invoices = (await this.allInvoices()).map((x) => x.inv);
    const since7 = new Date(now.getTime() - 7 * 86400000).toISOString().slice(0, 10);
    const buckets = await this.loadBuckets(since7 < today ? new Date(now.getTime() - 40 * 86400000).toISOString().slice(0, 10) : today, today);
    const st = await this.kit.settings();
    const out: CreditPosition[] = [];
    for (const p of ws.profiles.filter((x) => x.entity_type === "CLIENT" || x.entity_type === "CUSTOMER")) {
      const prefs = await this.clientPrefs(p.carrier_id);
      const mine = invoices.filter((i) => i.client_id === p.carrier_id && i.status !== "void");
      const open = mine.filter((i) => i.status === "issued");
      const outBase = round2(open.reduce((s, i) => s + outstanding(i) / (i.fx || 1), 0));
      const billedTo = mine.reduce((m, i) => (i.period_to > m ? i.period_to : m), "");
      const sinceDay = billedTo ? new Date(Date.parse(`${billedTo}T00:00:00Z`) + 86400000).toISOString().slice(0, 10) : new Date(now.getTime() - 30 * 86400000).toISOString().slice(0, 10);
      const common = { buckets: buckets.filter((b) => b.client_id === p.carrier_id), profiles: ws.profiles, clientRates: ws.client_rates, vendorRates: ws.vendor_rates, billOn: st.bill_on };
      const unbilled = sinceDay <= today ? leakageReport({ ...common, from: sinceDay, to: today }).totals.revenue : 0;
      const last7 = leakageReport({ ...common, from: since7, to: today }).totals.revenue;
      const overdueDays = open.reduce((m, i) => (stateOf(i, now) === "overdue" ? Math.max(m, Math.floor((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${i.due_at}T00:00:00Z`)) / 86400000)) : m), 0);
      out.push(creditPosition({ terms: prefs.terms, wallet_balance: p.wallet_balance, outstanding: outBase, unbilled, avg_daily_spend: last7 / 7, max_overdue_days: overdueDays }));
    }
    return out;
  }
  async creditList(a: Actor): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Credit control");
    const { ws } = await this.kit.workspace();
    const names = new Map(ws.profiles.map((p) => [p.carrier_id, p.company_name] as const));
    return ok({ base_currency: ws.settings.base_currency, positions: (await this.creditPositions()).map((p) => ({ ...p, client_name: names.get(p.client_id) ?? p.client_id, status: ws.profiles.find((x) => x.carrier_id === p.client_id)?.status })).sort((x, y) => y.exposure - x.exposure) });
  }
  /** Suspends active clients that are over their limit and have auto-suspend ON. Letting a client back in is always a person's decision (Billing screen). */
  async creditEnforce(a: Actor | "scheduler"): Promise<Res> {
    const actor: Actor = a === "scheduler" ? { id: 0, name: "Credit watch", role: "superadmin" } : a;
    if (!allowed(actor, FIN_MANAGE)) return forbid("Credit enforcement");
    return this.kit.serial(async () => {
      const { ws } = await this.kit.workspace();
      const plan = planCreditActions(await this.creditPositions(), ws.profiles);
      if (!plan.length) return ok({ suspended: [] });
      const ids = new Set(plan.map((p) => p.client_id));
      await this.kit.saveWorkspace({ ...ws, profiles: ws.profiles.map((p) => (ids.has(p.carrier_id) ? { ...p, status: "Suspended" as const } : p)) });
      for (const p of plan) {
        await this.kit.audit(actor, "credit.suspend", { client_id: p.client_id, reasons: p.reasons });
        for (const m of (await this.d.members()).filter((x) => ["ceo", "director", "super_admin", "superadmin"].includes(x.role))) await this.d.notifyApp(m.id, `Client suspended: ${p.client_id}`, p.reasons.join(" ")).catch(() => undefined);
      }
      return ok({ suspended: plan });
    });
  }

  /* ================================ reconciliation ================================ */
  async reconRun(a: Actor, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Reconciliation");
    const vendor = clean(b.vendor_id, 64), from = b.from, to = b.to;
    if (!vendor || !isDay(from) || !isDay(to) || from > to) return bad("Choose the vendor and the invoice period.");
    let rows: string[][];
    try { rows = this.rowsOf(b); } catch (err) { return bad(err instanceof Error ? err.message : "The file could not be read."); }
    let lines;
    try { lines = parseVendorInvoice(rows); } catch (err) { return bad(err instanceof Error ? err.message : "The invoice could not be read."); }
    const { ws } = await this.kit.workspace();
    if (!ws.profiles.some((p) => p.carrier_id === vendor && p.entity_type === "VENDOR")) return bad("Unknown vendor.", 404);
    const st = await this.kit.settings();
    const report = reconcile({ vendor_id: vendor, buckets: await this.loadBuckets(from, to), lines: lines.lines, vendorRates: ws.vendor_rates, from, to, basis: b.basis === "delivered" ? "delivered" : b.basis === "submitted" ? "submitted" : st.vendor_bills_on });
    const rec = await this.d.store.create(E.recon, { report, errors: lines.errors.slice(0, 20), by: a.name, at: this.d.now().toISOString(), currency: ws.settings.base_currency });
    await this.kit.audit(a, "recon.run", { id: rec.id, vendor, from, to, claim: report.totals.claim });
    return ok({ id: rec.id, report, errors: lines.errors.slice(0, 20), currency: ws.settings.base_currency }, 201);
  }
  async reconList(a: Actor): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Reconciliation");
    return ok({ recons: (await this.d.store.records(E.recon)).slice(0, 100).map((r) => { const rep = r.payload.report as ReconReport; return { id: r.id, vendor_id: rep.vendor_id, from: rep.from, to: rep.to, totals: rep.totals, at: r.payload.at, by: r.payload.by }; }) });
  }
  async reconGet(a: Actor, id: number): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Reconciliation");
    const r = await this.d.store.one(E.recon, id);
    return r ? ok({ id, ...r.payload }) : bad("Not found", 404);
  }
  async disputeCreate(a: Actor, reconId: number): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Disputes");
    const r = await this.d.store.one(E.recon, reconId);
    if (!r) return bad("Not found", 404);
    if ((await this.d.store.records(E.dispute)).some((x) => x.payload.recon_id === reconId)) return bad("A dispute already exists for this reconciliation.", 409);
    try {
      const d = createDispute(r.payload.report as ReconReport, `DSP-${this.d.newId().slice(0, 8).toUpperCase()}`, a.name, this.d.now());
      const rec = await this.d.store.create(E.dispute, { ...d, recon_id: reconId } as unknown as Record<string, unknown>);
      await this.kit.audit(a, "dispute.create", { id: rec.id, dispute: d.id, claim: d.claim });
      return ok({ id: rec.id, dispute: d }, 201);
    } catch (err) { return bad(err instanceof Error ? err.message : "Could not open the dispute."); }
  }
  async disputeList(a: Actor): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Disputes");
    return ok({ disputes: (await this.d.store.records(E.dispute)).map((r) => ({ ...(r.payload as unknown as Dispute), ref: (r.payload as unknown as Dispute).id, id: r.id })).sort((x, y) => y.id - x.id).slice(0, 200) });
  }
  async disputeMove(a: Actor, id: number, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Disputes");
    const r = await this.d.store.one(E.dispute, id);
    if (!r) return bad("Not found", 404);
    try {
      const next = moveDispute(r.payload as unknown as Dispute, clean(b.status, 20) as DisputeStatus, a.name, scrubPii(clean(b.note, 300)), this.d.now(), num(b.credited) ?? undefined);
      await this.d.store.update(E.dispute, id, { ...r.payload, ...next } as unknown as Record<string, unknown>);
      await this.kit.audit(a, "dispute.move", { id, status: next.status, credited: next.credited });
      return ok({ id, dispute: next });
    } catch (err) { return bad(err instanceof Error ? err.message : "Not allowed."); }
  }
  async disputeMail(a: Actor, id: number, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Disputes");
    const r = await this.d.store.one(E.dispute, id);
    if (!r) return bad("Not found", 404);
    const { ws } = await this.kit.workspace();
    const d = r.payload as unknown as Dispute;
    const vendor = ws.profiles.find((p) => p.carrier_id === d.vendor_id);
    const mail = disputeEmail(d, vendor?.company_name ?? d.vendor_id, ws.settings.base_currency, (await this.kit.settings()).seller.name);
    const to = (Array.isArray(b.to) ? b.to.map(String) : []).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (!to.length) return ok({ ...mail, sent: false });
    const sent = await this.d.sendMail(to, mail.subject, mail.text);
    await this.kit.audit(a, "dispute.mail", { id, to, ok: sent.ok });
    return sent.ok ? ok({ ...mail, sent: true }) : bad(sent.message, 502);
  }

  /* ================================ rates, notices, margin guard ================================ */
  async ratesPending(a: Actor): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Billing");
    const { ws } = await this.kit.workspace();
    const st = await this.kit.settings();
    const history = await this.syncRateHistory();
    const changes = pendingChanges(ws.client_rates, history, this.today());
    const guard = marginGuard(changes.map((c) => ({ client_id: c.client_id, mcc_mnc: c.mcc_mnc, custom_rate: c.new_rate })), ws, st.margin_floor_pct);
    return ok({ changes: changes.map((c, i) => ({ ...c, rate_id: ws.client_rates.find((r) => r.client_id === c.client_id && r.mcc_mnc === c.mcc_mnc)?.id, guard: guard[i] })), floor_pct: st.margin_floor_pct, min_notice_days: st.min_notice_days });
  }
  async ratesRequestDeploy(a: Actor, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Deploying rates");
    const { ws } = await this.kit.workspace();
    const st = await this.kit.settings();
    const history = await this.syncRateHistory();
    let changes = pendingChanges(ws.client_rates, history, this.today());
    const ids = Array.isArray(b.rate_ids) ? new Set(b.rate_ids.map(String)) : null;
    if (ids) changes = changes.filter((c) => { const r = ws.client_rates.find((x) => x.client_id === c.client_id && x.mcc_mnc === c.mcc_mnc); return !!r && ids.has(r.id); });
    const guard = marginGuard(changes.map((c) => ({ client_id: c.client_id, mcc_mnc: c.mcc_mnc, custom_rate: c.new_rate })), ws, st.margin_floor_pct);
    const below = guard.filter((g) => g.verdict === "below_cost");
    if (below.length) return { status: 422, body: { error: `${below.length} rate(s) are below the cost of the best route and cannot be deployed: ${below.slice(0, 6).map((b) => `${b.client_id} ${b.mcc_mnc}`).join(", ")}${below.length > 6 ? ", …" : ""}. Fix them first.`, below_cost: below } };
    const names = Object.fromEntries(ws.profiles.map((p) => [p.carrier_id, p.company_name]));
    const plan = planRateChange(changes, this.today(), clean(b.effective_from, 10), { minNoticeDaysIncrease: st.min_notice_days, waiverReason: clean(b.waiver_reason, 200) }, names, st.seller.name);
    if (!plan.ok) return { status: 422, body: { error: plan.errors.join(" "), errors: plan.errors } };
    const rateIds = changes.map((c) => ws.client_rates.find((x) => x.client_id === c.client_id && x.mcc_mnc === c.mcc_mnc)!.id);
    const r = await this.approvalCreate(a, { kind: "rate_deploy", title: `Deploy ${changes.length} rate(s) from ${clean(b.effective_from, 10)}`, payload: { rate_ids: rateIds, effective_from: clean(b.effective_from, 10), waiver_reason: clean(b.waiver_reason, 200), entries: plan.entries, notices: plan.notices, below_floor: guard.filter((g) => g.verdict === "below_floor").length } });
    return r.status >= 400 ? r : { status: 202, body: { ...(r.body as object), changes: changes.length, notices: plan.notices.length } };
  }
  async noticeList(a: Actor): Promise<Res> {
    if (!allowed(a, FIN_VIEW)) return forbid("Billing");
    return ok({ notices: (await this.d.store.records(E.notice)).slice(0, 200).map((r) => ({ id: r.id, ...r.payload })) });
  }
  async noticeSend(a: Actor, id: number, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE)) return forbid("Sending notices");
    const r = await this.d.store.one(E.notice, id);
    if (!r) return bad("Not found", 404);
    const to = (Array.isArray(b.to) ? b.to.map(String) : [(await this.clientPrefs(clean(r.payload.client_id, 64))).billing.email]).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (!to.length) return bad("No valid e-mail address for this client.");
    const sent = await this.d.sendMail(to, clean(r.payload.subject, 200), clean(r.payload.text, 8000));
    if (sent.ok) await this.d.store.update(E.notice, id, { ...r.payload, status: "sent", sent_at: this.d.now().toISOString(), sent_by: a.name, sent_to: to });
    await this.kit.audit(a, "notice.send", { id, to, ok: sent.ok });
    return sent.ok ? ok({ sent: true, to }) : bad(sent.message, 502);
  }

  /* ================================ approvals (four-eyes) ================================ */
  private view(rec: StoredLike, actor: Actor) {
    const req = settle(rec.payload as unknown as ApprovalRequest, this.d.now());
    const can = canDecide(req, actor, this.d.now());
    return { ...req, ref: req.id, id: rec.id, result: clean(rec.payload.result, 300), can_decide: can.ok, why_not: can.ok ? "" : can.reason };
  }
  async approvalCreate(a: Actor, b: Record<string, unknown>): Promise<Res> {
    const kind = clean(b.kind, 30) as ApprovalKind;
    if (!APPROVAL_KINDS.includes(kind)) return bad("Unknown request type.");
    const payload = isObj(b.payload) ? { ...b.payload } : {};
    if (kind === "credit_change") { if (!clean(payload.client_id, 64)) return bad("Choose the client."); }
    if (kind === "invoice_void" && !idOf(payload.invoice_id)) return bad("Choose the invoice.");
    if (kind === "new_vendor" && !clean(payload.vendor_id, 64)) return bad("Choose the vendor.");
    if (kind === "route_block" && (!clean(payload.client_id, 64) || !/^\d{3}-\d{2,3}$/.test(clean(payload.mcc_mnc, 8)))) return bad("Choose the client and the network.");
    try {
      const req = createRequest({ kind, title: clean(b.title, 160) || kind, payload, by: a, now: this.d.now(), id: this.d.newId() });
      const rec = await this.d.store.create(E.approval, req as unknown as Record<string, unknown>);
      await this.kit.audit(a, "approval.request", { id: rec.id, kind, title: req.title });
      for (const m of await this.d.members()) if (req.needs.includes(m.role) && m.id !== a.id) await this.d.notifyApp(m.id, "Approval needed", req.title).catch(() => undefined);
      return ok({ id: rec.id, request: req }, 201);
    } catch (err) { return bad(err instanceof Error ? err.message : "Could not create the request.", 403); }
  }
  async approvalList(a: Actor, q: { status?: string }): Promise<Res> {
    if (!allowed(a, NOC_VIEW)) return forbid("Approvals");
    let rows = (await this.d.store.records(E.approval)).map((r) => this.view(r, a));
    if (q.status) rows = rows.filter((r) => r.status === q.status);
    return ok({ approvals: rows.sort((x, y) => y.id - x.id).slice(0, 200) });
  }
  async approvalDecide(a: Actor, id: number, b: Record<string, unknown>): Promise<Res> {
    const rec = await this.d.store.one(E.approval, id);
    if (!rec) return bad("Not found", 404);
    const decision = b.decision === "approved" ? "approved" : b.decision === "rejected" ? "rejected" : null;
    if (!decision) return bad("Decision must be approved or rejected.");
    let next: ApprovalRequest;
    try { next = decide(rec.payload as unknown as ApprovalRequest, a, decision, scrubPii(clean(b.note, 300)), this.d.now()); } catch (err) { return bad(err instanceof Error ? err.message : "Not allowed.", 403); }
    let result = "";
    if (decision === "approved") { try { result = await this.applyApproval(next, a); } catch (err) { result = `Approved, but it could not be applied: ${err instanceof Error ? err.message : "error"}`; this.d.log("approval apply failed", err); } }
    await this.d.store.update(E.approval, id, { ...next, result } as unknown as Record<string, unknown>);
    await this.kit.audit(a, `approval.${decision}`, { id, kind: next.kind, title: next.title, result });
    await this.d.notifyApp(next.requested_by.id, `Request ${decision}`, `${next.title}${result ? ` - ${result}` : ""}`).catch(() => undefined);
    return ok(this.view({ ...rec, payload: { ...next, result } as unknown as Record<string, unknown> }, a));
  }
  async approvalCancel(a: Actor, id: number): Promise<Res> {
    const rec = await this.d.store.one(E.approval, id);
    if (!rec) return bad("Not found", 404);
    try {
      const next = cancelApproval(rec.payload as unknown as ApprovalRequest, a, this.d.now());
      await this.d.store.update(E.approval, id, next as unknown as Record<string, unknown>);
      await this.kit.audit(a, "approval.cancel", { id });
      return ok(this.view({ ...rec, payload: next as unknown as Record<string, unknown> }, a));
    } catch (err) { return bad(err instanceof Error ? err.message : "Not allowed.", 403); }
  }
  async pendingApprovalCount(): Promise<number> {
    return (await this.d.store.records(E.approval)).filter((r) => settle(r.payload as unknown as ApprovalRequest, this.d.now()).status === "pending").length;
  }

  /** What an approved request actually does. Returns a one-line result that is shown next to the request. */
  private async applyApproval(req: ApprovalRequest, approver: Actor): Promise<string> {
    const p = req.payload;
    switch (req.kind) {
      case "rate_deploy": {
        const ids = new Set((p.rate_ids as string[]) ?? []);
        const { ws } = await this.kit.workspace();
        const history = mergeHistory(await this.syncRateHistory(), (p.entries as RateEntry[]) ?? []);
        let n = 0;
        const at = this.d.now().toISOString();
        const client_rates = ws.client_rates.map((r) => { if (!ids.has(r.id)) return r; n++; return { ...r, approval_status: "Deployed" as const, approved_by: `${approver.name} (with ${req.requested_by.name})`, approved_at: at }; });
        await this.kit.saveWorkspace({ ...ws, client_rates });
        await this.saveHistory(history);
        for (const nt of (p.notices as Array<{ client_id: string; subject: string; text: string }>) ?? []) await this.d.store.create(E.notice, { client_id: nt.client_id, subject: nt.subject, text: nt.text, effective_from: p.effective_from, status: "ready", created_at: at });
        return `${n} rate(s) deployed from ${clean(p.effective_from, 10)}; ${((p.notices as unknown[]) ?? []).length} notice(s) ready to send.`;
      }
      case "credit_change": {
        const clientId = clean(p.client_id, 64);
        const cur = await this.clientPrefs(clientId);
        const terms = { ...(isObj(p.terms) ? (p.terms as unknown as CreditTerms) : cur.terms), limit: Math.max(0, num(p.new_limit) ?? cur.terms.limit) };
        await this.saveClient(clientId, { ...cur.terms, ...terms, client_id: clientId }, cur.billing);
        return `Credit limit for ${clientId} is now ${money(terms.limit)}.`;
      }
      case "new_vendor": {
        const { ws } = await this.kit.workspace();
        const id = clean(p.vendor_id, 64);
        if (!ws.profiles.some((x) => x.carrier_id === id && x.entity_type === "VENDOR")) throw new Error("Vendor not found");
        await this.kit.saveWorkspace({ ...ws, profiles: ws.profiles.map((x) => (x.carrier_id === id ? { ...x, status: "Active" as const } : x)) });
        return `Vendor ${id} is now Active.`;
      }
      case "invoice_void": {
        const id = idOf(p.invoice_id);
        const x = await this.inv(id);
        if (!x) throw new Error("Invoice not found");
        await this.d.store.update(E.invoice, id, voidInvoice(x.inv) as unknown as Record<string, unknown>);
        return `Invoice ${x.inv.number} is void.`;
      }
      case "route_block": {
        const hours = Math.min(168, Math.max(1, num(p.hours) ?? 24));
        const until = new Date(this.d.now().getTime() + hours * 3600000).toISOString();
        await this.d.store.create(E.block, { client_id: clean(p.client_id, 64), mcc_mnc: clean(p.mcc_mnc, 8), until, reason: clean(p.reason, 200), approval: req.id, by: approver.name });
        const alert = clean(p.alert_key, 200);
        if (alert) { const f = (await this.d.store.records(E.fraud)).find((r) => r.payload.key === alert); if (f) await this.d.store.update(E.fraud, f.id, { ...f.payload, status: "blocked" }); }
        return `Blocked ${clean(p.mcc_mnc, 8)} for ${clean(p.client_id, 64)} until ${until.slice(0, 16).replace("T", " ")} UTC. The gateway picks it up from the block list.`;
      }
      default: return "";
    }
  }

  /** What the signed-in person may do here: the page uses it to show only the tabs that work for them. */
  me(a: Actor): Res {
    return ok({ id: a.id, name: a.name, role: a.role, can_view_money: allowed(a, FIN_VIEW), can_manage_money: allowed(a, FIN_MANAGE), can_view_noc: allowed(a, NOC_VIEW), can_manage_noc: allowed(a, NOC_MANAGE) });
  }

  /** Used by tests and the settings screen. */
  async settingsGet(a: Actor): Promise<Res> { return allowed(a, NOC_VIEW) ? ok({ settings: await this.kit.settings() }) : forbid("Settings"); }
  async settingsSet(a: Actor, b: Record<string, unknown>): Promise<Res> {
    if (!allowed(a, FIN_MANAGE) && !(allowed(a, NOC_MANAGE) && Object.keys(b).every((k) => ["quality", "fraud", "rota", "chain", "trace_keep_days"].includes(k)))) return forbid("Changing these settings");
    const next = sanitizeSettings(b, await this.kit.settings());
    await this.kit.saveSettings(next);
    await this.kit.audit(a, "settings.change", { keys: Object.keys(b) });
    return ok({ settings: next });
  }
}

export type { TrafficRecord };
