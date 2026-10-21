/**
 * Advanced Tools catalog API. Read-only: configuration, testing and deletion stay in the existing
 * Integration Center routes (/ops/integrations*), which are Cloud-Administrator only.
 *
 *   GET /connectors/catalog   desk users: groups and entries the caller's role may see, with a truthful state per entry
 *   GET /connectors/webhooks  desk users: whether the alarm webhook is switched on (never its secret)
 *   GET /connectors/audit     staff and above: integration events plus security activity
 *
 * Visibility is decided HERE, on the server (canSee). Hiding a sidebar item is never the security boundary.
 * The router is mounted after the sign-in middleware, so req.member is always present.
 */
import { Router, type IRouter } from "express";
import { rows } from "../lib/noc-engine";
import { CATALOG_VIEWS, CONNECTORS, GROUPS, STATE_LABEL, canSee, rollUpState } from "../lib/connectors";
import { CATEGORIES, integrationState } from "../lib/ops-center";
import { SUPPORTED_SOURCES } from "../lib/nms-normalize";
import { requireDesk, roleOf } from "./ops-center";

const router: IRouter = Router();
const INT = "ops-integration", INT_EV = "ops-integration-event";
const clean = (v: unknown) => String(v ?? "").trim();

router.get("/connectors/catalog", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  const role = roleOf(req);
  const now = Date.now();
  const records = await rows(INT);
  const byCategory = new Map<string, { id: number; name: string; environment: string; status: string; stage: string; enabled: boolean; lastSuccessAt: string | null; reason: string }[]>();
  for (const r of records) {
    const st = integrationState(r.payload as never, now);
    const list = byCategory.get(clean(r.payload.category)) ?? [];
    list.push({ id: r.id, name: clean(r.payload.name), environment: clean(r.payload.environment), status: st.status, stage: st.stage, enabled: r.payload.enabled !== false, lastSuccessAt: (r.payload.lastSuccessAt as string) ?? null, reason: st.reason });
    byCategory.set(clean(r.payload.category), list);
  }
  const groups = GROUPS.map((g) => {
    const entries = CONNECTORS.filter((c) => c.group === g.id && canSee(c.access, role, true)).map((c) => {
      const instances = c.category ? byCategory.get(c.category) ?? [] : [];
      const state = rollUpState(c, instances);
      return {
        id: c.id, name: c.name, provider: c.provider, implementation: c.implementation, href: c.href ?? null, capabilities: c.capabilities,
        requiredPermissions: c.requiredPermissions, events: c.events, needs: c.needs ?? null, note: c.note ?? null,
        category: c.category ?? null, defaultEndpoint: c.defaultEndpoint ?? null, secretFormat: c.test?.secretFormat ?? null,
        authMethod: c.test?.authMethod ?? null, apiKeyHeader: c.test?.apiKeyHeader ?? null,
        scope: "organization", state, stateLabel: STATE_LABEL[state], instances,
      };
    });
    return { id: g.id, label: g.label, entries };
  }).filter((g) => g.entries.length || g.id === "catalog");
  res.set("Cache-Control", "no-store");
  res.json({
    generatedAt: new Date(now).toISOString(),
    role,
    groups,
    views: CATALOG_VIEWS,
    // One source of truth for the registration form, so the client list can never drift from the server list.
    categories: Object.entries(CATEGORIES).map(([key, v]) => [key, v.label]),
  });
});

router.get("/connectors/webhooks", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  res.set("Cache-Control", "no-store");
  res.json({
    configured: String(process.env.NMS_WEBHOOK_SECRET ?? "").length >= 16,
    path: "/api/v1/alarms/webhook/:source",
    sources: SUPPORTED_SOURCES,
    signature: "Header x-signature: sha256=<hex HMAC-SHA256 of the raw body>, or a shared token in x-webhook-token / Authorization: Bearer.",
    note: "Alarms are de-duplicated by source and external ID. The secret is set on the server (NMS_WEBHOOK_SECRET) and is never shown.",
  });
});

router.get("/connectors/audit", async (req, res) => {
  if (!(await requireDesk(req, res))) return;
  if (!canSee("staff", roleOf(req), true)) { res.status(404).json({ error: "Not found" }); return; }
  const [events, integrations, acts] = await Promise.all([rows(INT_EV), rows(INT), rows("activity")]);
  const names = new Map(integrations.map((r) => [r.id, clean(r.payload.name)]));
  const items = [
    ...events.slice(0, 200).map((e) => ({ at: clean(e.payload.at) || e.createdAt.toISOString(), source: "integration", subject: names.get(Number(e.payload.integrationId)) ?? "Removed integration", type: clean(e.payload.type), ok: e.payload.ok !== false, summary: clean(e.payload.summary), by: clean(e.payload.by) })),
    ...acts.filter((a) => ["security", "noc"].includes(clean(a.payload.category))).slice(0, 200).map((a) => ({ at: a.createdAt.toISOString(), source: clean(a.payload.category), subject: clean(a.payload.action), type: "activity", ok: true, summary: clean(a.payload.detail), by: "" })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 200);
  res.set("Cache-Control", "no-store");
  res.json(items);
});

export default router;
