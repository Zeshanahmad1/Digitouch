/**
 * Cloud Administrator access control.
 *
 * Replaces the old per-user "page lock" code. Everything here is GLOBAL and is
 * controlled only from the Cloud Administrator panel:
 *
 *   - per page:  enabled (on/off) · locked (🔐/🔓) · readOnly
 *   - app-wide:  maintenance mode (manual toggle + optional schedule)
 *
 * State lives in the generic `operation_records` table (entities below), so no
 * schema migration is needed. A short in-process cache keeps the per-request
 * check cheap; every write invalidates it immediately.
 *
 * The Cloud Administrator (stored role value "superadmin") is never restricted.
 *
 * NOTE: this file talks to the DB directly (not through routes/operation.ts)
 * so that operation.ts can import it without a circular dependency.
 */
import { and, desc, eq } from "drizzle-orm";
import { db, operationRecordsTable } from "@workspace/db";
import { publish } from "./realtime";

export const PAGE_ENTITY = "access-page";
export const MAINTENANCE_ENTITY = "access-maintenance";
export const MAINTENANCE_LOG_ENTITY = "access-maintenance-log";

export const MAINTENANCE_BANNER =
  "Web app is under maintenance. Please wait for some time. Thank you for your patience.";

/**
 * Which API paths belong to which page (page id = the page's route).
 * Used for server-side enforcement. Pages without an entry are still
 * controlled on the frontend; add a prefix here to enforce them on the API too.
 */
export const PAGE_API_PREFIXES: Record<string, string[]> = {
  "/": ["/dashboard/summary", "/activity"],
  "/databases": ["/databases"],
  "/duplicates": ["/duplicate-analyses"],
  "/translator": ["/translations"],
  "/tickets": ["/support", "/tickets"],
  "/live-support": ["/support/chat"],
  "/chat": ["/chat"],
  "/notices": ["/notices"],
  "/monitoring": ["/operations", "/monitoring", "/support/management/live", "/monitoring/health", "/monitoring/alerts"],
  "/team": ["/team"],
  "/meetings": ["/meetings"],
  "/settings": ["/support/email-config", "/reports"],
  "/complaints": ["/complaints"],
  "/noc-operations": ["/noc"],
  "/noc-setup": ["/org", "/shifts"],
};

/** Only application routes may be controlled. This is not a role-grant mechanism. */
export const RESTRICTABLE_PAGE_IDS = new Set(Object.keys(PAGE_API_PREFIXES));
export function isRestrictablePageId(value: unknown): value is string {
  const pageId = sanitizePageId(value);
  return Boolean(pageId && RESTRICTABLE_PAGE_IDS.has(pageId) && pageId !== "/cloud-administrator");
}

/** Always reachable: needed to render the app shell, read state, or sign out. */
const ALWAYS_ALLOWED = [
  "/team/me",
  "/access",
  "/profile",
  "/notifications",
  "/realtime",
  "/healthz",
];

export const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const startsWithPath = (path: string, prefix: string) =>
  path === prefix || path.startsWith(`${prefix}/`);

export type PageControl = {
  pageId: string;
  enabled: boolean;
  locked: boolean;
  readOnly: boolean;
};

export type MaintenanceState = {
  enabled: boolean; // manual master switch
  note: string;
  scheduleStart: string | null;
  scheduleEnd: string | null;
};

type Row = { id: number; payload: Record<string, unknown>; createdAt: Date; updatedAt: Date };

async function rows(entity: string): Promise<Row[]> {
  const result = await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, entity))
    .orderBy(desc(operationRecordsTable.createdAt));
  return result as Row[];
}

const clean = (v: unknown) => String(v ?? "").trim();

/** Page ids are routes ("/chat"). Reject anything else so junk can't be stored. */
export function sanitizePageId(value: unknown): string | null {
  const id = clean(value);
  if (!/^\/[a-z0-9\-/]{0,60}$/i.test(id)) return null;
  return id;
}

function toControl(row: Row): PageControl | null {
  const pageId = sanitizePageId(row.payload.pageId);
  if (!pageId) return null;
  return {
    pageId,
    enabled: row.payload.enabled !== false,
    locked: row.payload.locked === true,
    readOnly: row.payload.readOnly === true,
  };
}

function toMaintenance(row: Row | undefined): MaintenanceState {
  const p = row?.payload ?? {};
  const date = (v: unknown) => {
    const s = clean(v);
    return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : null;
  };
  return {
    enabled: p.enabled === true,
    note: clean(p.note).slice(0, 300),
    scheduleStart: date(p.scheduleStart),
    scheduleEnd: date(p.scheduleEnd),
  };
}

type Snapshot = {
  at: number;
  pages: Map<string, PageControl>;
  maintenance: MaintenanceState;
};
let cache: Snapshot | null = null;
const TTL_MS = 2500;

export function invalidateAccessCache() {
  cache = null;
}

export async function loadSnapshot(): Promise<Snapshot> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache;
  const [pageRows, maintRows] = await Promise.all([
    rows(PAGE_ENTITY),
    rows(MAINTENANCE_ENTITY),
  ]);
  const pages = new Map<string, PageControl>();
  for (const row of pageRows) {
    const control = toControl(row);
    if (control && !pages.has(control.pageId)) pages.set(control.pageId, control);
  }
  cache = { at: Date.now(), pages, maintenance: toMaintenance(maintRows[0]) };
  return cache;
}

/** Manual switch OR inside the scheduled window. */
export function maintenanceActive(state: MaintenanceState, now = Date.now()): boolean {
  if (state.enabled) return true;
  if (state.scheduleStart && state.scheduleEnd) {
    return now >= Date.parse(state.scheduleStart) && now < Date.parse(state.scheduleEnd);
  }
  return false;
}

/** Which page does this API path belong to? Longest matching prefix wins. */
export function pageForApiPath(path: string): string | null {
  if (ALWAYS_ALLOWED.some((p) => startsWithPath(path, p))) return null;
  let best: { id: string; len: number } | null = null;
  for (const [id, prefixes] of Object.entries(PAGE_API_PREFIXES)) {
    for (const prefix of prefixes) {
      if (startsWithPath(path, prefix) && (!best || prefix.length > best.len)) {
        best = { id, len: prefix.length };
      }
    }
  }
  return best?.id ?? null;
}

export type AccessDecision =
  | { allowed: true }
  | { allowed: false; status: number; body: Record<string, unknown> };

/** Server-side gate used for every authenticated API request. */
export async function decideAccess(args: {
  isCloudAdmin: boolean;
  method: string;
  apiPath: string;
}): Promise<AccessDecision> {
  if (args.isCloudAdmin) return { allowed: true };
  const snap = await loadSnapshot();
  const alwaysOk = ALWAYS_ALLOWED.some((p) => startsWithPath(args.apiPath, p));

  if (!alwaysOk && maintenanceActive(snap.maintenance)) {
    return {
      allowed: false,
      status: 503,
      body: { error: MAINTENANCE_BANNER, maintenance: true },
    };
  }
  const page = pageForApiPath(args.apiPath);
  const control = page ? snap.pages.get(page) : undefined;
  if (!page || !control) return { allowed: true };

  if (!control.enabled) {
    return {
      allowed: false,
      status: 403,
      body: { error: "This page is currently unavailable.", pageDisabled: true },
    };
  }
  if (control.locked) {
    return {
      allowed: false,
      status: 403,
      body: { error: "This page is locked.", pageLocked: true },
    };
  }
  if (control.readOnly && WRITE_METHODS.has(args.method)) {
    return {
      allowed: false,
      status: 403,
      body: { error: "This page is read-only right now.", readOnly: true },
    };
  }
  return { allowed: true };
}

/** Minimal view for the browser: only pages that deviate from the defaults. */
export async function publicAccessView() {
  const snap = await loadSnapshot();
  const pages: Record<string, { enabled?: false; locked?: true; readOnly?: true }> = {};
  for (const control of snap.pages.values()) {
    const entry: { enabled?: false; locked?: true; readOnly?: true } = {};
    if (!control.enabled) entry.enabled = false;
    if (control.locked) entry.locked = true;
    if (control.readOnly) entry.readOnly = true;
    if (Object.keys(entry).length) pages[control.pageId] = entry;
  }
  return {
    maintenance: {
      enabled: maintenanceActive(snap.maintenance),
      note: snap.maintenance.note,
    },
    pages,
  };
}

export async function publicMaintenanceView() {
  const snap = await loadSnapshot();
  return {
    enabled: maintenanceActive(snap.maintenance),
    note: snap.maintenance.note,
    message: MAINTENANCE_BANNER,
  };
}

/* ------------------------------ writes ------------------------------ */

export async function listPageControls(): Promise<PageControl[]> {
  return [...(await loadSnapshot()).pages.values()];
}

export async function savePageControl(
  pageId: string,
  patch: Partial<Pick<PageControl, "enabled" | "locked" | "readOnly">>,
  by: string,
): Promise<PageControl> {
  const existing = (await rows(PAGE_ENTITY)).find(
    (r) => sanitizePageId(r.payload.pageId) === pageId,
  );
  const current = existing ? toControl(existing)! : { pageId, enabled: true, locked: false, readOnly: false };
  const next: PageControl = {
    pageId,
    enabled: patch.enabled ?? current.enabled,
    locked: patch.locked ?? current.locked,
    readOnly: patch.readOnly ?? current.readOnly,
  };
  const payload = { ...next, updatedBy: by, updatedAt: new Date().toISOString() };
  if (existing) {
    await db
      .update(operationRecordsTable)
      .set({ payload, updatedAt: new Date() })
      .where(and(eq(operationRecordsTable.id, existing.id), eq(operationRecordsTable.entity, PAGE_ENTITY)));
  } else {
    await db.insert(operationRecordsTable).values({ entity: PAGE_ENTITY, payload });
  }
  invalidateAccessCache();
  publish({ type: "access-changed" });
  return next;
}

export async function getMaintenance() {
  invalidateAccessCache();
  const snap = await loadSnapshot();
  const log = (await rows(MAINTENANCE_LOG_ENTITY)).slice(0, 50).map((r) => ({
    id: r.id,
    action: clean(r.payload.action),
    by: clean(r.payload.by),
    detail: clean(r.payload.detail),
    at: r.createdAt.toISOString(),
  }));
  return {
    ...snap.maintenance,
    active: maintenanceActive(snap.maintenance),
    banner: MAINTENANCE_BANNER,
    log,
  };
}

export async function saveMaintenance(
  input: { enabled?: unknown; note?: unknown; scheduleStart?: unknown; scheduleEnd?: unknown },
  by: string,
) {
  const [row] = await rows(MAINTENANCE_ENTITY);
  const current = toMaintenance(row);
  const date = (v: unknown, fallback: string | null) => {
    if (v === undefined) return fallback;
    const s = clean(v);
    if (!s) return null;
    if (Number.isNaN(Date.parse(s))) throw new Error("Invalid schedule date.");
    return new Date(s).toISOString();
  };
  const enabled = input.enabled === undefined ? current.enabled : input.enabled === true;
  let scheduleStart = date(input.scheduleStart, current.scheduleStart);
  let scheduleEnd = date(input.scheduleEnd, current.scheduleEnd);
  // Turning maintenance OFF clears any schedule so it cannot silently re-trigger.
  if (input.enabled === false) {
    scheduleStart = null;
    scheduleEnd = null;
  }
  if (scheduleStart && scheduleEnd && Date.parse(scheduleEnd) <= Date.parse(scheduleStart)) {
    throw new Error("The end time must be after the start time.");
  }
  const next = {
    enabled,
    note: input.note === undefined ? current.note : clean(input.note).slice(0, 300),
    scheduleStart,
    scheduleEnd,
    updatedBy: by,
    updatedAt: new Date().toISOString(),
  };
  if (row) {
    await db
      .update(operationRecordsTable)
      .set({ payload: next, updatedAt: new Date() })
      .where(and(eq(operationRecordsTable.id, row.id), eq(operationRecordsTable.entity, MAINTENANCE_ENTITY)));
  } else {
    await db.insert(operationRecordsTable).values({ entity: MAINTENANCE_ENTITY, payload: next });
  }
  const changed =
    enabled !== current.enabled
      ? enabled
        ? "Maintenance mode turned ON"
        : "Maintenance mode turned OFF"
      : scheduleStart !== current.scheduleStart || scheduleEnd !== current.scheduleEnd
        ? "Maintenance schedule changed"
        : input.note !== undefined && next.note !== current.note
          ? "Maintenance note changed"
          : null;
  if (changed) {
    await db.insert(operationRecordsTable).values({
      entity: MAINTENANCE_LOG_ENTITY,
      payload: {
        action: changed,
        by,
        detail: scheduleStart && scheduleEnd ? `Window ${scheduleStart} → ${scheduleEnd}` : "",
      },
    });
  }
  invalidateAccessCache();
  publish({ type: "access-changed" });
  return getMaintenance();
}

/**
 * One-time (idempotent) cleanup of the legacy per-user lock data: removes the
 * `lockedPages` field from every team-member record.
 */
export async function purgeLegacyLocks(): Promise<number> {
  let cleaned = 0;
  for (const row of await rows("team-member")) {
    if ("lockedPages" in row.payload) {
      const { lockedPages: _legacy, ...rest } = row.payload;
      await db
        .update(operationRecordsTable)
        .set({ payload: rest })
        .where(and(eq(operationRecordsTable.id, row.id), eq(operationRecordsTable.entity, "team-member")));
      cleaned += 1;
    }
  }
  return cleaned;
}
