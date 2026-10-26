/**
 * Express wiring for the Traffic & Money module. All rules live in traffic-service.ts / traffic-ops-service.ts; this file only maps URLs to them.
 *   Staff API (signed in):   /traffic/...         (see the list in docs/TRAFFIC-MONEY-API.md)
 *   Gateway API (token):     POST /v1/traffic/ingest, POST /v1/traffic/heartbeat, GET /v1/traffic/blocklist   (Bearer TRAFFIC_INGEST_SECRET)
 */
import { Router } from "express";
import type { IRouter, Request, Response } from "express";
import { verifyWebhook } from "./webhook-auth";
import type { MoneyService } from "./traffic-service";
import type { OpsService } from "./traffic-ops-service";
import type { Res, StoredLike } from "./traffic-store";
import type { Actor } from "./approvals";

const clean = (v: unknown): string => String(v ?? "").trim();
const idOf = (v: unknown): number => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n > 0 ? n : 0; };
const q1 = (v: unknown): string | undefined => { const s = Array.isArray(v) ? clean(v[0]) : clean(v); return s === "" ? undefined : s; };
const body = (req: Request): Record<string, unknown> => (typeof req.body === "object" && req.body !== null && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {});

function actorOf(req: Request, res: Response): Actor | null {
  const member = (req as Request & { member?: StoredLike }).member;
  if (!member) { res.status(401).json({ error: "Sign in required." }); return null; }
  return { id: member.id, name: clean(member.payload.name) || clean(member.payload.email) || "User", role: clean(member.payload.role) || "member" };
}
function send(res: Response, r: Res): void {
  if (r.file) {
    res.set({ "Content-Type": r.file.type, "Content-Disposition": `attachment; filename="${r.file.name.replace(/[^A-Za-z0-9._-]/g, "_")}"`, "Cache-Control": "no-store" });
    res.status(r.status).send(r.file.data);
    return;
  }
  res.set("Cache-Control", "no-store");
  res.status(r.status).json(r.body ?? {});
}

export function createTrafficRouters(money: MoneyService, ops: OpsService, env: Record<string, string | undefined>, log: (message: string, err: unknown) => void = () => {}): { router: IRouter; publicRouter: IRouter } {
  const router: IRouter = Router();
  const publicRouter: IRouter = Router();

  type H = (a: Actor, req: Request) => Promise<Res>;
  const wire = (method: "get" | "post" | "put", path: string, h: H) => {
    router[method](path, async (req: Request, res: Response): Promise<void> => {
      const a = actorOf(req, res);
      if (!a) return;
      try { send(res, await h(a, req)); } catch (err) { log(`traffic ${method} ${path} failed`, err); res.status(500).json({ error: "Something went wrong. Nothing was lost; please try again." }); }
    });
  };

  wire("get", "/traffic/me", async (a) => money.me(a));

  // data in
  wire("post", "/traffic/import", (a, r) => money.importCdr(a, body(r)));
  wire("get", "/traffic/imports", (a) => money.importsList(a));
  wire("get", "/traffic/summary", (a, r) => money.summary(a, { from: q1(r.query.from), to: q1(r.query.to), group_by: q1(r.query.group_by) }));
  wire("get", "/traffic/settings", (a) => money.settingsGet(a));
  wire("put", "/traffic/settings", (a, r) => money.settingsSet(a, body(r)));

  // clients, invoices, payments, credit
  wire("get", "/traffic/clients/:id", (a, r) => money.clientGet(a, clean(r.params.id)));
  wire("put", "/traffic/clients/:id", (a, r) => money.clientSet(a, clean(r.params.id), body(r)));
  wire("post", "/traffic/invoices", (a, r) => money.invoiceGenerate(a, body(r)));
  wire("get", "/traffic/invoices", (a, r) => money.invoiceList(a, { client_id: q1(r.query.client_id), state: q1(r.query.state) }));
  wire("get", "/traffic/invoices/:id", (a, r) => money.invoiceGet(a, idOf(r.params.id)));
  wire("post", "/traffic/invoices/:id/issue", (a, r) => money.invoiceIssue(a, idOf(r.params.id)));
  wire("post", "/traffic/invoices/:id/pay", (a, r) => money.invoicePay(a, idOf(r.params.id), body(r)));
  wire("post", "/traffic/invoices/:id/credit-note", (a, r) => money.invoiceCredit(a, idOf(r.params.id), body(r)));
  wire("post", "/traffic/invoices/:id/void", (a, r) => money.invoiceVoid(a, idOf(r.params.id)));
  wire("post", "/traffic/invoices/:id/send", (a, r) => money.invoiceSend(a, idOf(r.params.id), body(r)));
  wire("get", "/traffic/invoices/:id/pdf", (a, r) => money.invoiceFile(a, idOf(r.params.id), "pdf"));
  wire("get", "/traffic/invoices/:id/csv", (a, r) => money.invoiceFile(a, idOf(r.params.id), "csv"));
  wire("get", "/traffic/aging", (a) => money.invoiceAging(a));
  wire("post", "/traffic/payments", (a, r) => money.paymentAllocate(a, body(r)));
  wire("get", "/traffic/credit", (a) => money.creditList(a));
  wire("post", "/traffic/credit/enforce", (a) => money.creditEnforce(a));

  // vendor reconciliation and disputes
  wire("post", "/traffic/recon", (a, r) => money.reconRun(a, body(r)));
  wire("get", "/traffic/recon", (a) => money.reconList(a));
  wire("get", "/traffic/recon/:id", (a, r) => money.reconGet(a, idOf(r.params.id)));
  wire("post", "/traffic/recon/:id/dispute", (a, r) => money.disputeCreate(a, idOf(r.params.id)));
  wire("get", "/traffic/disputes", (a) => money.disputeList(a));
  wire("post", "/traffic/disputes/:id/move", (a, r) => money.disputeMove(a, idOf(r.params.id), body(r)));
  wire("post", "/traffic/disputes/:id/mail", (a, r) => money.disputeMail(a, idOf(r.params.id), body(r)));

  // rate changes and approvals
  wire("get", "/traffic/rates/pending", (a) => money.ratesPending(a));
  wire("post", "/traffic/rates/deploy-request", (a, r) => money.ratesRequestDeploy(a, body(r)));
  wire("get", "/traffic/notices", (a) => money.noticeList(a));
  wire("post", "/traffic/notices/:id/send", (a, r) => money.noticeSend(a, idOf(r.params.id), body(r)));
  wire("get", "/traffic/approvals", (a, r) => money.approvalList(a, { status: q1(r.query.status) }));
  wire("post", "/traffic/approvals", (a, r) => money.approvalCreate(a, body(r)));
  wire("post", "/traffic/approvals/:id/decide", (a, r) => money.approvalDecide(a, idOf(r.params.id), body(r)));
  wire("post", "/traffic/approvals/:id/cancel", (a, r) => money.approvalCancel(a, idOf(r.params.id)));

  // route quality and fraud
  wire("get", "/traffic/routing", (a, r) => ops.routing(a, { hours: Number(q1(r.query.hours)) || undefined }));
  wire("post", "/traffic/routing/stage", (a, r) => ops.routingStage(a, body(r)));
  wire("get", "/traffic/scorecards", (a, r) => ops.scorecards(a, { days: Number(q1(r.query.days)) || undefined }));
  wire("get", "/traffic/probes", (a) => ops.probeList(a));
  wire("post", "/traffic/probes", (a, r) => ops.probeAdd(a, body(r)));
  wire("post", "/traffic/fraud/scan", (a) => ops.fraudScan(a));
  wire("get", "/traffic/fraud", (a, r) => ops.fraudList(a, { status: q1(r.query.status) }));
  wire("post", "/traffic/fraud/:id/act", (a, r) => ops.fraudAct(a, idOf(r.params.id), body(r)));

  // NOC
  wire("get", "/traffic/wallboard", (a) => ops.wallboard(a));
  wire("post", "/traffic/incidents/run", (a) => ops.incidentsRun(a));
  wire("post", "/traffic/vendor-escalate", (a, r) => ops.vendorEscalate(a, body(r)));
  wire("get", "/traffic/trace", (a, r) => ops.trace(a, { msg_id: q1(r.query.msg_id), number: q1(r.query.number), client_id: q1(r.query.client_id), from: q1(r.query.from), to: q1(r.query.to) }));
  wire("get", "/traffic/portal/:clientId", (a, r) => ops.portalView(a, clean(r.params.clientId)));
  wire("get", "/traffic/oncall", (a) => ops.rotaNow(a));
  wire("get", "/traffic/pages", (a) => ops.pageList(a));
  wire("post", "/traffic/pages", (a, r) => ops.pageCreate(a, body(r)));
  wire("post", "/traffic/pages/:id/ack", (a, r) => ops.pageAck(a, idOf(r.params.id)));

  // executive
  wire("get", "/traffic/cockpit", (a, r) => ops.cockpit(a, { from: q1(r.query.from), to: q1(r.query.to) }));
  wire("get", "/traffic/board-pack.pdf", (a, r) => ops.boardPack(a, { from: q1(r.query.from), to: q1(r.query.to) }));
  wire("post", "/traffic/board-pack/send", (a) => ops.boardPackSend(a));
  wire("get", "/traffic/audit", (a, r) => ops.auditList(a, { limit: Number(q1(r.query.limit)) || undefined }));
  wire("get", "/traffic/audit/verify", (a) => ops.auditVerify(a));

  /* ------------------------------ gateway (token) ------------------------------ */
  function verifyGateway(req: Request, res: Response): boolean {
    const auth = clean(req.headers.authorization);
    const check = verifyWebhook({
      secret: env.TRAFFIC_INGEST_SECRET,
      token: clean(req.headers["x-webhook-token"]),
      bearer: auth.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : "",
      signature: clean(req.headers["x-signature"]),
      rawBody: (req as Request & { rawBody?: string }).rawBody ?? null,
    });
    if (check.ok) return true;
    res.status(check.reason === "disabled" ? 503 : 401).json({ error: check.reason === "disabled" ? "Traffic ingest is not configured (set TRAFFIC_INGEST_SECRET, 16+ characters)." : "Unauthorized" });
    return false;
  }
  const gate = (path: string, method: "get" | "post", fn: (req: Request) => Promise<Res>) => {
    publicRouter[method](path, async (req: Request, res: Response): Promise<void> => {
      if (!verifyGateway(req, res)) return;
      try { send(res, await fn(req)); } catch (err) { log(`gateway ${path} failed`, err); res.status(500).json({ error: "Could not process the request." }); }
    });
  };
  gate("/v1/traffic/ingest", "post", (r) => money.ingestBatch(r.body));
  gate("/v1/traffic/heartbeat", "post", (r) => ops.heartbeat(r.body));
  gate("/v1/traffic/blocklist", "get", () => ops.blocklist());

  return { router, publicRouter };
}
