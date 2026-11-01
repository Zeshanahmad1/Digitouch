/**
 * Billing & Routing API (persistence, Excel upload parsing and Excel download).
 *
 *   GET    /billing/workspace?since=N   profiles, vendor rates, client rates and settings (unchanged:true when version == N)
 *   PUT    /billing/workspace           save with optimistic locking (baseVersion); 409 returns the latest copy
 *   POST   /billing/parse               read an uploaded .xlsx / .csv and suggest the column mapping (nothing is saved)
 *   GET    /billing/sheets              saved rate sheets (without rows)
 *   POST   /billing/sheets              save a new rate sheet
 *   GET    /billing/sheets/:id          one rate sheet with all rows
 *   PUT    /billing/sheets/:id          save edits with optimistic locking
 *   DELETE /billing/sheets/:id          delete a rate sheet
 *   POST   /billing/export              styled .xlsx download ({kind:"sheet", sheetId, compareWith} or {kind:"matrix"})
 *
 * Who: CEO, Admin, Senior Operations Manager and Cloud Administrator may read and download; only the Senior Operations
 * Manager and the Cloud Administrator may change anything (that includes Approve & Deploy, which is stamped with who and when).
 * Data lives in the generic records store (entities "billing-workspace" and "billing-sheet"), so there is no new table.
 */
import { Router } from "express";
import type { IRouter, Request, Response } from "express";
import {
  LIMITS, emptyWorkspace, findHeaderRow, headersOf, sanitizeRows, sanitizeSettings, sanitizeWorkspace, suggestMapping,
} from "./billing-core";
import type { ClientRate, RateSheet, Workspace } from "./billing-core";
import { rateSheetWorkbook, matrixWorkbook } from "./billing-export";
import { readUpload } from "./xlsx-read";

export type StoredLike = { id: number; payload: Record<string, unknown>; createdAt: Date; updatedAt: Date };
export interface BillingStore {
  records(entity: string): Promise<StoredLike[]>;
  one(entity: string, id: number): Promise<StoredLike | undefined>;
  create(entity: string, payload: Record<string, unknown>): Promise<StoredLike>;
  update(entity: string, id: number, payload: Record<string, unknown>): Promise<StoredLike | undefined>;
  remove(entity: string, id: number): Promise<boolean>;
}

export const WORKSPACE_ENTITY = "billing-workspace";
export const SHEET_ENTITY = "billing-sheet";
// "member" = NOC agents. When the Assistant Manager role is added later, put it here (view) or in MANAGE_ROLES (edit).
export const VIEW_ROLES = new Set(["ceo", "director", "member", "admin", "manager", "super_admin", "superadmin"]);
// CEO, Director Operations, Senior Operations Manager (super_admin) and Cloud Administrator (superadmin) may edit; Admin and NOC agents view only.
export const MANAGE_ROLES = new Set(["ceo", "director", "super_admin", "superadmin"]);

const clean = (v: unknown): string => String(v ?? "").trim();
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const idParam = (v: string | string[] | undefined): number => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

interface Actor {
  id: number;
  name: string;
  role: string;
  canManage: boolean;
}

function actorOf(req: Request, res: Response, needManage: boolean): Actor | null {
  const member = (req as Request & { member?: StoredLike }).member;
  if (!member) { res.status(401).json({ error: "Sign in required." }); return null; }
  const role = clean(member.payload.role) || "member";
  if (!VIEW_ROLES.has(role)) { res.status(403).json({ error: "Billing & Routing is not available for your role." }); return null; }
  const canManage = MANAGE_ROLES.has(role);
  if (needManage && !canManage) { res.status(403).json({ error: "View only: the Senior Operations Manager or Cloud Administrator must make and approve changes." }); return null; }
  return { id: member.id, name: clean(member.payload.name) || clean(member.payload.email) || "User", role, canManage };
}

export function createBillingRouter(store: BillingStore, log: (message: string, err: unknown) => void = () => {}): IRouter {
  const router: IRouter = Router();

  const workspaceRecord = async (): Promise<StoredLike | undefined> => {
    const all = await store.records(WORKSPACE_ENTITY);
    return all.sort((a, b) => a.id - b.id)[0];
  };
  const toWorkspace = (rec: StoredLike | undefined): Workspace => {
    if (!rec) return emptyWorkspace();
    const checked = sanitizeWorkspace(rec.payload);
    const version = typeof rec.payload.version === "number" ? rec.payload.version : 0;
    return checked.ok ? { ...checked.value, version } : emptyWorkspace();
  };
  const toSheet = (rec: StoredLike): RateSheet => {
    const p = rec.payload;
    const rows = sanitizeRows(p.rows);
    return {
      id: String(rec.id), version: typeof p.version === "number" ? p.version : 1, name: clean(p.name) || `Sheet ${rec.id}`, filename: clean(p.filename),
      uploaded_by: clean(p.uploaded_by), uploaded_at: clean(p.uploaded_at) || rec.createdAt.toISOString(), settings: sanitizeSettings(p.settings), rows: rows.ok ? rows.value : [],
    };
  };
  const meta = (s: RateSheet) => ({ id: s.id, version: s.version, name: s.name, filename: s.filename, uploaded_by: s.uploaded_by, uploaded_at: s.uploaded_at, rows: s.rows.length });
  const fail = (res: Response, what: string, err: unknown) => {
    log(what, err);
    res.status(500).json({ error: "Something went wrong on the server. Please try again." });
  };

  /* ---------------- workspace ---------------- */
  router.get("/billing/workspace", async (req, res) => {
    const me = actorOf(req, res, false); if (!me) return;
    try {
      const ws = toWorkspace(await workspaceRecord());
      res.set("Cache-Control", "no-store");
      if (clean(req.query.since) !== "" && Number(req.query.since) === ws.version) { res.json({ unchanged: true, version: ws.version, canManage: me.canManage, role: me.role }); return; }
      res.json({ workspace: ws, canManage: me.canManage, role: me.role });
    } catch (err) { fail(res, "billing workspace read failed", err); }
  });

  router.put("/billing/workspace", async (req, res) => {
    const me = actorOf(req, res, true); if (!me) return;
    try {
      const body = isObj(req.body) ? req.body : {};
      const baseVersion = typeof body.baseVersion === "number" ? body.baseVersion : -1;
      const checked = sanitizeWorkspace(body.workspace);
      if (!checked.ok) { res.status(400).json({ error: checked.error }); return; }
      const rec = await workspaceRecord();
      const stored = toWorkspace(rec);
      if (stored.version !== baseVersion) {
        res.status(409).json({ error: "Someone else changed this page. The latest copy was loaded; please repeat your last change.", workspace: stored });
        return;
      }
      // Approve & Deploy is stamped here, not in the browser: who and when, and only when the price or status actually changed.
      const now = new Date().toISOString();
      const before = new Map(stored.client_rates.map((c) => [c.id, c]));
      const client_rates: ClientRate[] = checked.value.client_rates.map((c) => {
        const rest: ClientRate = { ...c };
        delete rest.approved_by;
        delete rest.approved_at;
        if (c.approval_status !== "Deployed") return rest;
        const old = before.get(c.id);
        if (old && old.approval_status === "Deployed" && old.custom_rate === c.custom_rate && old.approved_by) return { ...rest, approved_by: old.approved_by, approved_at: old.approved_at };
        return { ...rest, approved_by: me.name, approved_at: now };
      });
      const version = stored.version + 1;
      const payload = { ...checked.value, client_rates, version, updated_at: now, updated_by: me.name } as unknown as Record<string, unknown>;
      if (rec) await store.update(WORKSPACE_ENTITY, rec.id, payload);
      else await store.create(WORKSPACE_ENTITY, payload);
      res.json({ version });
    } catch (err) { fail(res, "billing workspace save failed", err); }
  });

  /* ---------------- upload parsing ---------------- */
  router.post("/billing/parse", async (req, res) => {
    const me = actorOf(req, res, true); if (!me) return;
    try {
      const body = isObj(req.body) ? req.body : {};
      const filename = clean(body.filename).slice(0, 200) || "upload.xlsx";
      const b64 = typeof body.data_base64 === "string" ? body.data_base64 : "";
      if (b64 === "") { res.status(400).json({ error: "No file was received." }); return; }
      const buf = Buffer.from(b64, "base64");
      let book;
      try { book = readUpload(filename, buf); } catch (err) { res.status(400).json({ error: err instanceof Error ? err.message : "The file could not be read." }); return; }
      const sheets = book.sheets
        .filter((s) => s.rows.length > 0)
        .map((s) => {
          const headerRow = findHeaderRow(s.rows);
          const headers = headersOf(s.rows, headerRow);
          const rows = s.rows.slice(headerRow + 1);
          return { name: s.name, headers, mapping: suggestMapping(headers, rows), rows: rows.map((r) => r.map((c) => (c.formula !== undefined ? { value: c.value, formula: c.formula } : { value: c.value }))) };
        });
      if (sheets.length === 0) { res.status(400).json({ error: "The file has no data rows." }); return; }
      res.json({ filename, sheets });
    } catch (err) { fail(res, "billing parse failed", err); }
  });

  /* ---------------- sheets ---------------- */
  router.get("/billing/sheets", async (req, res) => {
    const me = actorOf(req, res, false); if (!me) return;
    try {
      const all = (await store.records(SHEET_ENTITY)).map(toSheet).sort((a, b) => Date.parse(b.uploaded_at) - Date.parse(a.uploaded_at));
      res.set("Cache-Control", "no-store");
      res.json({ sheets: all.map(meta), canManage: me.canManage });
    } catch (err) { fail(res, "billing sheets list failed", err); }
  });

  router.post("/billing/sheets", async (req, res) => {
    const me = actorOf(req, res, true); if (!me) return;
    try {
      const body = isObj(req.body) ? req.body : {};
      const name = clean(body.name).slice(0, 80);
      if (name === "") { res.status(400).json({ error: "Give the sheet a name." }); return; }
      const rows = sanitizeRows(body.rows);
      if (!rows.ok) { res.status(400).json({ error: rows.error }); return; }
      if ((await store.records(SHEET_ENTITY)).length >= LIMITS.sheets) { res.status(400).json({ error: `At most ${LIMITS.sheets} sheets can be kept; delete an old one first.` }); return; }
      const payload = { version: 1, name, filename: clean(body.filename).slice(0, 200), uploaded_by: me.name, uploaded_at: new Date().toISOString(), settings: sanitizeSettings(body.settings), rows: rows.value };
      const rec = await store.create(SHEET_ENTITY, payload as unknown as Record<string, unknown>);
      res.status(201).json({ sheet: toSheet(rec) });
    } catch (err) { fail(res, "billing sheet create failed", err); }
  });

  router.get("/billing/sheets/:id", async (req, res) => {
    const me = actorOf(req, res, false); if (!me) return;
    try {
      const rec = await store.one(SHEET_ENTITY, idParam(req.params.id));
      if (!rec) { res.status(404).json({ error: "Sheet not found." }); return; }
      res.set("Cache-Control", "no-store");
      res.json({ sheet: toSheet(rec) });
    } catch (err) { fail(res, "billing sheet read failed", err); }
  });

  router.put("/billing/sheets/:id", async (req, res) => {
    const me = actorOf(req, res, true); if (!me) return;
    try {
      const rec = await store.one(SHEET_ENTITY, idParam(req.params.id));
      if (!rec) { res.status(404).json({ error: "Sheet not found." }); return; }
      const current = toSheet(rec);
      const body = isObj(req.body) ? req.body : {};
      if (body.baseVersion !== current.version) {
        res.status(409).json({ error: "Someone else changed this sheet. The latest copy was loaded; please repeat your last change.", sheet: current });
        return;
      }
      const rows = body.rows === undefined ? { ok: true as const, value: current.rows } : sanitizeRows(body.rows);
      if (!rows.ok) { res.status(400).json({ error: rows.error }); return; }
      const name = body.name === undefined ? current.name : clean(body.name).slice(0, 80);
      if (name === "") { res.status(400).json({ error: "Give the sheet a name." }); return; }
      const version = current.version + 1;
      const payload = { version, name, filename: current.filename, uploaded_by: current.uploaded_by, uploaded_at: current.uploaded_at, settings: body.settings === undefined ? current.settings : sanitizeSettings(body.settings), rows: rows.value };
      await store.update(SHEET_ENTITY, rec.id, payload as unknown as Record<string, unknown>);
      res.json({ version });
    } catch (err) { fail(res, "billing sheet save failed", err); }
  });

  router.delete("/billing/sheets/:id", async (req, res) => {
    const me = actorOf(req, res, true); if (!me) return;
    try {
      const ok = await store.remove(SHEET_ENTITY, idParam(req.params.id));
      if (!ok) { res.status(404).json({ error: "Sheet not found." }); return; }
      res.json({ ok: true });
    } catch (err) { fail(res, "billing sheet delete failed", err); }
  });

  /* ---------------- Excel download ---------------- */
  router.post("/billing/export", async (req, res) => {
    const me = actorOf(req, res, false); if (!me) return;
    try {
      const body = isObj(req.body) ? req.body : {};
      const ws = toWorkspace(await workspaceRecord());
      const stamp = new Date();
      const generatedAt = stamp.toISOString().slice(0, 16).replace("T", " ");
      let buffer: Buffer;
      let name: string;
      if (body.kind === "matrix") {
        buffer = matrixWorkbook(ws, generatedAt, me.name);
        name = `billing-routing-${stamp.toISOString().slice(0, 10)}.xlsx`;
      } else if (body.kind === "sheet") {
        const rec = await store.one(SHEET_ENTITY, idParam(String(body.sheetId ?? "")));
        if (!rec) { res.status(404).json({ error: "Sheet not found." }); return; }
        const sheet = toSheet(rec);
        let against: Parameters<typeof rateSheetWorkbook>[0]["against"] = { kind: "system" };
        const other = clean(body.compareWith);
        if (other !== "" && other !== "system") {
          const otherRec = await store.one(SHEET_ENTITY, idParam(other));
          if (!otherRec) { res.status(404).json({ error: "The sheet to compare with was not found." }); return; }
          const o = toSheet(otherRec);
          against = { kind: "sheet", name: o.name, rows: o.rows, settings: o.settings };
        }
        buffer = rateSheetWorkbook({ sheet, workspace: ws, against, generatedAt, by: me.name });
        name = `${sheet.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 60) || "rate-sheet"}-${stamp.toISOString().slice(0, 10)}.xlsx`;
      } else { res.status(400).json({ error: "Unknown export type." }); return; }
      res.set({
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "no-store",
      });
      res.status(200).send(buffer);
    } catch (err) { fail(res, "billing export failed", err); }
  });

  return router;
}
