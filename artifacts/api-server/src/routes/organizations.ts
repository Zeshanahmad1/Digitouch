// artifacts/api-server/src/routes/organizations.ts
/**
 * Organizations: group customers and tickets by company. Cloud Administrator only (same as the Customers page).
 *
 *   GET    /organizations        organizations with customer / ticket counts + suggested ones found in the customers
 *   GET    /organizations/:id    one organization: its customers and tickets
 *   POST   /organizations        { name, domain?, notes? }
 *   PATCH  /organizations/:id    any of name / domain / notes
 *   DELETE /organizations/:id    the organization only; customers and tickets are never touched
 *
 * Membership is computed when the page is read (see lib/organizations.ts), so nothing existing is migrated.
 * Mounted after the operation router: sign-in, suspension, device blocks and page switches are already enforced.
 */
import { Router, type IRouter, type Request, type Response } from "express";
import { activity, create, one, records, remove, update, type Stored } from "./operation";
import { belongsTo, parseOrgInput, suggestOrganizations, type OrgFacts } from "../lib/organizations";

const router: IRouter = Router();
const ORG = "organization";
const CUSTOMER = "portal-customer";
const COMPLAINT = "complaint-ticket";
const MAIL_TICKET = "ticket";

const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request): Stored | undefined => (req as Request & { member?: Stored }).member;
function cloudOnly(req: Request, res: Response): boolean {
  if (memberOf(req)?.payload.role === "superadmin") return true;
  res.status(404).json({ error: "Not found" });
  return false;
}
const factsOf = (o: Stored): OrgFacts => ({ id: o.id, name: clean(o.payload.name), domain: clean(o.payload.domain) });
const isOpen = (status: unknown) => !["resolved", "closed"].includes(clean(status));
const personOfMailTicket = (t: Stored) => ({
  email: clean(t.payload.requesterEmail || t.payload.customerEmail || t.payload.sender),
  company: clean(t.payload.requesterCompany),
  domain: clean(t.payload.senderDomain),
});

async function snapshot() {
  const [orgs, customers, complaints, mailTickets] = await Promise.all([records(ORG), records(CUSTOMER), records(COMPLAINT), records(MAIL_TICKET)]);
  return { orgs, customers, complaints, mailTickets };
}
type Snap = Awaited<ReturnType<typeof snapshot>>;

function membersOf(org: Stored, s: Snap) {
  const f = factsOf(org);
  const customers = s.customers.filter((c) => belongsTo(f, { email: c.payload.email, company: c.payload.company }));
  const ids = new Set(customers.map((c) => c.id));
  const complaints = s.complaints.filter((t) => ids.has(Number(t.payload.customerId)));
  const mail = s.mailTickets.filter((t) => belongsTo(f, personOfMailTicket(t)));
  return { customers, complaints, mail };
}

const viewOf = (org: Stored, s: Snap) => {
  const m = membersOf(org, s);
  return {
    id: org.id,
    name: clean(org.payload.name),
    domain: clean(org.payload.domain),
    notes: clean(org.payload.notes),
    customDomain: clean(org.payload.customDomain),
    loginIdentity: clean(org.payload.loginIdentity),
    customEmailDomain: clean(org.payload.customEmailDomain),
    numberingPrefix: clean(org.payload.numberingPrefix),
    enabledModules: (org.payload.enabledModules as Record<string, boolean>) || { alaris: true, noc: true, support: true, hr: true, finance: true },
    customerCount: m.customers.length,
    ticketCount: m.complaints.length + m.mail.length,
    openCount: m.complaints.filter((t) => isOpen(t.payload.status)).length + m.mail.filter((t) => isOpen(t.payload.status)).length,
    createdAt: org.createdAt.toISOString(),
  };
};

router.get("/organizations", async (req, res): Promise<void> => {
  if (!cloudOnly(req, res)) return;
  const s = await snapshot();
  const q = clean(req.query.q).toLowerCase();
  const list = s.orgs
    .map((o) => viewOf(o, s))
    .filter((o) => !q || `${o.name} ${o.domain}`.toLowerCase().includes(q))
    .sort((a, b) => b.openCount - a.openCount || a.name.localeCompare(b.name));
  const suggestions = suggestOrganizations(s.customers.map((c) => ({ email: c.payload.email, company: c.payload.company })), s.orgs.map(factsOf));
  res.set("Cache-Control", "no-store");
  res.json({ organizations: list, suggestions });
});

router.get("/organizations/:id", async (req, res): Promise<void> => {
  if (!cloudOnly(req, res)) return;
  const id = Number(req.params.id);
  const org = Number.isInteger(id) && id > 0 ? await one(ORG, id) : undefined;
  if (!org) { res.status(404).json({ error: "Organization not found" }); return; }
  const s = await snapshot();
  const m = membersOf(org, s);
  const tickets = [
    ...m.complaints.map((t) => ({ kind: "portal", id: t.id, ref: clean(t.payload.ref), subject: clean(t.payload.subject), status: clean(t.payload.status), priority: clean(t.payload.priority), createdAt: t.createdAt.toISOString() })),
    ...m.mail.map((t) => ({ kind: "mail", id: t.id, ref: clean(t.payload.dttNumber || t.payload.dtReference), subject: clean(t.payload.cleanSubject || t.payload.subject), status: clean(t.payload.status), priority: clean(t.payload.priority), createdAt: t.createdAt.toISOString() })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 100);
  res.json({
    organization: viewOf(org, s),
    customers: m.customers.map((c) => ({ id: c.id, name: clean(c.payload.name), email: clean(c.payload.email), type: clean(c.payload.type) || "customer" })),
    tickets,
  });
});

async function conflict(name: string, domain: string, exceptId?: number): Promise<string | null> {
  for (const o of await records(ORG)) {
    if (o.id === exceptId) continue;
    if (clean(o.payload.name).toLowerCase() === name.toLowerCase()) return "An organization with this name already exists.";
    if (domain && clean(o.payload.domain) === domain) return `The domain ${domain} already belongs to "${clean(o.payload.name)}".`;
  }
  return null;
}

router.post("/organizations", async (req, res): Promise<void> => {
  if (!cloudOnly(req, res)) return;
  const parsed = parseOrgInput(req.body);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  const v = parsed.value as { name: string; domain: string; notes: string };
  const clash = await conflict(v.name, v.domain);
  if (clash) { res.status(409).json({ error: clash }); return; }
  const org = await create(ORG, { name: v.name, domain: v.domain, notes: v.notes });
  await activity("Organization created", "customers", v.name);
  res.status(201).json(viewOf(org, await snapshot()));
});

router.patch("/organizations/:id", async (req, res): Promise<void> => {
  if (!cloudOnly(req, res)) return;
  const id = Number(req.params.id);
  const org = Number.isInteger(id) && id > 0 ? await one(ORG, id) : undefined;
  if (!org) { res.status(404).json({ error: "Organization not found" }); return; }
  const parsed = parseOrgInput(req.body, true);
  if (!parsed.ok) { res.status(400).json({ error: parsed.error }); return; }
  const next = { ...org.payload, ...parsed.value };
  const clash = await conflict(clean(next.name), clean(next.domain), org.id);
  if (clash) { res.status(409).json({ error: clash }); return; }
  const saved = await update(ORG, org.id, next);
  if (!saved) { res.status(404).json({ error: "Organization not found" }); return; }
  await activity("Organization updated", "customers", clean(next.name));
  res.json(viewOf(saved, await snapshot()));
});

router.delete("/organizations/:id", async (req, res): Promise<void> => {
  if (!cloudOnly(req, res)) return;
  const id = Number(req.params.id);
  const org = Number.isInteger(id) && id > 0 ? await one(ORG, id) : undefined;
  if (!org) { res.status(404).json({ error: "Organization not found" }); return; }
  await remove(ORG, org.id);
  await activity("Organization deleted", "customers", clean(org.payload.name));
  res.sendStatus(204);
});

export default router;
