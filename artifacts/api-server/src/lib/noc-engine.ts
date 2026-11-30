/**
 * NOC engine — the single operational core shared by BOTH ticket sources:
 *   kind "ticket"    → e-mail / manual support tickets (entity `ticket`)
 *   kind "complaint" → portal + staff complaints        (entity `complaint-ticket`)
 *
 * Everything configurable lives in the generic records table (no migration):
 *   noc-level · noc-designation · noc-team · noc-skill · noc-rule
 *   noc-escalation-rule · noc-settings · noc-event (audit trail)
 * Agent operational profile fields are stored on the `team-member` payload:
 *   nocLevel, designationId, teamIds[], skills[], availability, shiftStart,
 *   shiftEnd, managerId, portalAccess, notifyEmail
 *
 * The router (routeTicket) is the central engine: creation → [auto reply] →
 * route → agent → escalate (auto rules or manual) → resolve, all on the SAME
 * ticket with a full noc-event audit trail. Nothing here is exposed to
 * customers; public endpoints build their own limited views.
 *
 * Talks to the DB directly (not routes/operation.ts) to avoid import cycles.
 */
import { and, desc, eq } from "drizzle-orm";
import { db, operationRecordsTable } from "@workspace/db";
import { bumpRecords, cachedRead } from "./records-cache";
import { publish, publishTo } from "./realtime";
import { logger } from "./logger";
import { resolveAssignedNocLevel } from "./roles";
import { newPortalTrackToken, portalButtonHtml, portalButtonText, portalTrackUrl } from "./portal-links";
import { publicOrigin } from "./support-chat";
import { ackAction } from "./escalation";
import { slaAction, slaMessage } from "./sla-watch";
// Dynamic import (not a static one) to avoid a circular import: routes/operation.ts (which
// routes/org-settings.ts depends on) imports this file.
async function orgSettings() {
  return (await import("../routes/org-settings")).orgSettings();
}
import { triggerFires } from "./escalation-rules";
import { isLegacySlaJump, ladderPreset } from "./escalation-ladder";
import { slaDueFor, slaHoursFromEnv } from "./sla-policy";
import { chaseAction, chaseMessage, chasePolicy, type ChaseAction } from "./auto-chase";
import { autoApplyPlan, buildTriagePrompt, parseTriage, type Triage } from "./ai-triage";
import { triageEnabled, triageLLM, triageModel } from "./ai-triage-llm";
import { localTriage, type Doc as BrainDoc } from "./support-brain";
import { searchArticles, type Article } from "./kb";
import { setMailboxFlag } from "./mailbox-flag";

export type Kind = "ticket" | "complaint";
export const ENTITY: Record<Kind, string> = { ticket: "ticket", complaint: "complaint-ticket" };
export type Payload = Record<string, unknown>;
export type Row = { id: number; payload: Payload; createdAt: Date; updatedAt: Date };

export const AVAILABILITY = ["available", "busy", "away", "offline", "on_leave", "dnd"] as const;
const ROUTABLE_STATES = new Set(["available", "busy"]);

const clean = (v: unknown) => String(v ?? "").trim();
const asArray = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => clean(x)).filter(Boolean) : []);

/* ------------------------------ storage ------------------------------ */
export async function rows(entity: string): Promise<Row[]> {
  return cachedRead(entity, "noc", () => rowsUncached(entity));
}
async function rowsUncached(entity: string): Promise<Row[]> {
  return (await db
    .select()
    .from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, entity))
    .orderBy(desc(operationRecordsTable.createdAt))) as Row[];
}
export async function getRow(entity: string, id: number): Promise<Row | undefined> {
  const [r] = await db
    .select()
    .from(operationRecordsTable)
    .where(and(eq(operationRecordsTable.entity, entity), eq(operationRecordsTable.id, id)));
  return r as Row | undefined;
}
export async function insertRow(entity: string, payload: Payload): Promise<Row> {
  try { return await insertRowRaw(entity, payload); } finally { bumpRecords(entity); }
}
async function insertRowRaw(entity: string, payload: Payload): Promise<Row> {
  const [r] = await db.insert(operationRecordsTable).values({ entity, payload }).returning();
  return r as Row;
}
export async function saveRow(entity: string, id: number, payload: Payload): Promise<Row | undefined> {
  try { return await saveRowRaw(entity, id, payload); } finally { bumpRecords(entity); }
}
async function saveRowRaw(entity: string, id: number, payload: Payload): Promise<Row | undefined> {
  const [r] = await db
    .update(operationRecordsTable)
    .set({ payload, updatedAt: new Date() })
    .where(and(eq(operationRecordsTable.entity, entity), eq(operationRecordsTable.id, id)))
    .returning();
  return r as Row | undefined;
}
export async function deleteRow(entity: string, id: number): Promise<boolean> {
  try { return await deleteRowRaw(entity, id); } finally { bumpRecords(entity); }
}
async function deleteRowRaw(entity: string, id: number): Promise<boolean> {
  const d = await db
    .delete(operationRecordsTable)
    .where(and(eq(operationRecordsTable.entity, entity), eq(operationRecordsTable.id, id)))
    .returning({ id: operationRecordsTable.id });
  return d.length > 0;
}

/* ------------------------------- seed ------------------------------- */
export const E = {
  level: "noc-level",
  designation: "noc-designation",
  team: "noc-team",
  skill: "noc-skill",
  rule: "noc-rule",
  esc: "noc-escalation-rule",
  settings: "noc-settings",
  event: "noc-event",
  seeded: "noc-seeded",
  seededV2: "noc-seeded-v2",
} as const;

let seeding: Promise<void> | null = null;
/** Creates sensible defaults ONCE (never re-creates what an admin deleted). */
export function ensureSeed(): Promise<void> {
  seeding ??= (async () => {
    if ((await rows(E.seeded)).length) return;
    await insertRow(E.seeded, { at: new Date().toISOString() });
    const levels: [string, string, number][] = [
      ["l1", "L1 – Junior NOC", 1],
      ["l2", "L2", 2],
      ["l3", "L3", 3],
      ["senior", "Senior Engineer / Supervisor", 4],
      ["manager", "Operations Manager", 5],
      ["senior_manager", "Senior Operations Manager", 6],
    ];
    for (const [key, name, rank] of levels) await insertRow(E.level, { key, name, rank, active: true });
    for (const name of ["Routing", "Switching", "Firewall", "Linux", "Windows", "Cloud", "AWS", "Azure", "Security", "VPN", "Monitoring", "Database", "VoIP"])
      await insertRow(E.skill, { name, active: true });
    const teamIds: Record<string, number> = {};
    for (const name of ["NOC Operations", "Network Operations", "Security Operations", "Cloud Operations", "Infrastructure", "Service Desk"]) {
      const t = await insertRow(E.team, { name, leadMemberId: null, levelKeys: levels.map((l) => l[0]), skills: [], active: true });
      teamIds[name] = t.id;
    }
    const des: [string, string][] = [
      ["Junior NOC Engineer", "l1"], ["NOC Engineer L1", "l1"], ["NOC Engineer L2", "l2"], ["NOC Engineer L3", "l3"],
      ["Senior NOC Engineer", "senior"], ["NOC Supervisor", "senior"], ["NOC Team Lead", "senior"],
      ["Operations Manager", "manager"], ["Senior Operations Manager", "senior_manager"],
    ];
    for (const [name, levelKey] of des) await insertRow(E.designation, { name, levelKey, teamIds: [], active: true });
    await insertRow(E.settings, {
      defaultTeamId: teamIds["NOC Operations"], defaultLevelKey: "l1", maxLoad: 15,
      autoReplyMode: "manual",
      autoReplySubject: "We received your request {{ref}}",
      autoReplyBody: `Hello {{name}},\n\nThank you for contacting ${(await orgSettings()).companyName}. Your request "{{subject}}" was received and logged as {{ref}}. Our NOC team is working on it and will reply shortly.`,
      autoEscalation: true,
    });
    await insertRow(E.rule, { name: "Urgent tickets → L2 first", order: 1, active: true, match: { priorities: ["urgent"] }, action: { levelKey: "l2", teamId: null, skills: [] } });
    await insertRow(E.rule, { name: "Firewall / VPN issues", order: 2, active: true, match: { keywords: ["firewall", "vpn"] }, action: { levelKey: null, teamId: teamIds["Network Operations"], skills: ["Firewall", "VPN"] } });
    await insertRow(E.esc, { name: "L1 inactive 30 min → next level", active: true, trigger: { type: "inactive", minutes: 30, fromLevelKey: "l1", priorities: [] }, target: { kind: "next-level" } });
    await insertRow(E.esc, { name: "L2 inactive 60 min → next level", active: true, trigger: { type: "inactive", minutes: 60, fromLevelKey: "l2", priorities: [] }, target: { kind: "next-level" } });
    await insertRow(E.esc, { name: "L3 inactive 120 min → Senior", active: true, trigger: { type: "inactive", minutes: 120, fromLevelKey: "l3", priorities: [] }, target: { kind: "next-level" } });
    await insertRow(E.esc, { name: "SLA breached → Operations Manager", active: true, trigger: { type: "sla-breach", minutes: 0, fromLevelKey: "", priorities: [] }, target: { kind: "level", levelKey: "manager" } });
  })().catch((err) => {
    seeding = null;
    logger.error({ err }, "NOC seed failed");
  });
  return seeding;
}

/** Adds "Assistant Manager" once to databases seeded before it existed (never re-creates it if an admin deletes it). */
let assistantV2: Promise<void> | null = null;
function ensureAssistantManager(): Promise<void> {
  assistantV2 ??= addAssistantManagerOnce().catch((err) => { assistantV2 = null; throw err; });
  return assistantV2;
}
async function addAssistantManagerOnce() {
  if ((await rows(E.seededV2)).length) return;
  await insertRow(E.seededV2, { at: new Date().toISOString() });
  const existing = await rows(E.level);
  if (existing.some((r) => clean(r.payload.key) === "assistant_manager")) return;
  await insertRow(E.level, { key: "assistant_manager", name: "Assistant Manager", rank: 4.5, active: true });
  await insertRow(E.designation, { name: "Assistant Manager", levelKey: "assistant_manager", teamIds: [], active: true });
  for (const t of await rows(E.team)) {
    const keys = Array.isArray(t.payload.levelKeys) ? t.payload.levelKeys.map(String) : [];
    if (!keys.includes("assistant_manager")) await saveRow(E.team, t.id, { ...t.payload, levelKeys: [...keys, "assistant_manager"] });
  }
}

export type Level = { id: number; key: string; name: string; rank: number; active: boolean };
export async function getLevels(): Promise<Level[]> {
  await ensureSeed();
  await ensureAssistantManager().catch((err) => logger.error({ err }, "assistant manager level failed"));
  return (await rows(E.level))
    .map((r) => ({ id: r.id, key: clean(r.payload.key), name: clean(r.payload.name), rank: Number(r.payload.rank) || 0, active: r.payload.active !== false }))
    .sort((a, b) => a.rank - b.rank);
}
export async function getSettings(): Promise<Payload & { id?: number }> {
  await ensureSeed();
  const [r] = await rows(E.settings);
  return r ? { id: r.id, ...r.payload } : {};
}

/* ------------------------------ events ------------------------------ */
export async function logEvent(kind: Kind, ticketId: number, type: string, by: string, detail = "") {
  await insertRow(E.event, { kind, ticketId, type, by, detail: detail.slice(0, 400) }).catch(() => undefined);
  publish({ type: "complaints-changed", reason: "noc" });
}

/* --------------------------- notifications --------------------------- */
/** Persisted internal notification (shows in the existing notification bell). */
export async function notifyMember(memberId: number, title: string, body: string, link = "", level: "info" | "success" | "warning" | "danger" = "info") {
  await insertRow("noc-notification", { memberId, title: title.slice(0, 160), body: body.slice(0, 400), link, level }).catch(() => undefined);
  publishTo([memberId], { type: "notify", title: title.slice(0, 160), link });
}

/* ------------------------------- shifts ------------------------------- */
export const SHIFT = "noc-shift";
export type ShiftOcc = { shiftId: number; date: string; start: Date; end: Date };
const pad2 = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const at = (date: string, hhmm: string) => { const [y, m, d] = date.split("-").map(Number); const [h, mi] = hhmm.split(":").map(Number); return new Date(y, m - 1, d, h, mi || 0, 0); };

/** Expands a (possibly recurring) shift record into concrete occurrences overlapping [from, to]. */
export function expandShift(r: Row, from: Date, to: Date): ShiftOcc[] {
  const p = r.payload;
  if (clean(p.status) === "cancelled") return [];
  const date0 = clean(p.date), start = clean(p.start), end = clean(p.end);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date0) || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end)) return [];
  const rec = clean(p.recurrence) || "none";
  const until = clean(p.recurUntil) && /^\d{4}-\d{2}-\d{2}$/.test(clean(p.recurUntil)) ? clean(p.recurUntil) : date0;
  const out: ShiftOcc[] = [];
  const base = at(date0, "00:00");
  for (let i = 0; i < 400; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + (rec === "weekly" ? i * 7 : i));
    const ds = ymd(d);
    if (ds > until || (rec === "none" && i > 0)) break;
    if (rec === "none" && ds !== date0) break;
    const s0 = at(ds, start);
    let e0 = at(ds, end);
    if (e0 <= s0) e0 = new Date(e0.getTime() + 86_400_000); // overnight shift
    if (e0 >= from && s0 <= to) out.push({ shiftId: r.id, date: ds, start: s0, end: e0 });
    if (s0 > to) break;
  }
  return out;
}

let dutyCache: { at: number; map: Map<number, { scheduled: boolean; onDuty: boolean }> } | null = null;
export function invalidateDuty() { dutyCache = null; }
/** memberId → scheduled? / on duty right now? (null = person has no scheduled shifts at all) */
export async function dutyMap(now = new Date()) {
  if (dutyCache && Date.now() - dutyCache.at < 20_000) return dutyCache.map;
  const map = new Map<number, { scheduled: boolean; onDuty: boolean }>();
  const from = new Date(now.getTime() - 2 * 86_400_000), to = new Date(now.getTime() + 2 * 86_400_000);
  for (const r of await rows(SHIFT)) {
    const members = Array.isArray(r.payload.memberIds) ? r.payload.memberIds.map(Number) : [];
    if (clean(r.payload.status) === "cancelled") continue;
    const occ = expandShift(r, from, to);
    const live = occ.some((o) => o.start <= now && now < o.end);
    for (const m of members) {
      const cur = map.get(m) ?? { scheduled: true, onDuty: false };
      map.set(m, { scheduled: true, onDuty: cur.onDuty || live });
    }
  }
  dutyCache = { at: Date.now(), map };
  return map;
}

/* --------------------------- ticket adapter --------------------------- */
export function normPriority(v: unknown): "low" | "medium" | "high" | "urgent" {
  const s = clean(v).toLowerCase();
  if (/p1|critical|urgent|sev ?1/.test(s)) return "urgent";
  if (/p2|high|sev ?2/.test(s)) return "high";
  if (/p3|medium|normal|sev ?3/.test(s)) return "medium";
  return "low";
}

export type NocTicket = {
  kind: Kind; id: number; ref: string; subject: string; body: string; category: string; source: string;
  priority: ReturnType<typeof normPriority>; status: string; open: boolean;
  assigneeId: number | null; assigneeName: string | null;
  teamId: number | null; teamName: string | null; level: string | null;
  requiredSkills: string[]; dueAt: string | null; createdAt: string;
  requesterName: string; requesterEmail: string; company: string;
  routedAt: string | null; lastAgentActivityAt: string | null; escalationCount: number; mentionedAdmin: boolean;
  portalUrl: string | null;
};

export function adapt(kind: Kind, r: Row): NocTicket {
  const p = r.payload;
  const isC = kind === "complaint";
  const status = isC ? clean(p.status) || "new" : clean(p.managementStatus) || clean(p.status) || "New";
  const open = !/^(resolved|closed)$/i.test(status);
  const assigneeRaw = isC ? p.assigneeId : p.assignedTo;
  return {
    kind, id: r.id,
    ref: isC ? clean(p.ref) : clean(p.dtReference || p.dttNumber) || `#${r.id}`,
    subject: clean(p.subject) || "Untitled ticket",
    body: clean(isC ? p.description : p.body),
    category: clean(p.category),
    source: isC ? clean(p.source) || "internal" : clean(p.source) || "email",
    priority: normPriority(p.priority),
    status, open,
    assigneeId: assigneeRaw == null || assigneeRaw === "" ? null : Number(assigneeRaw),
    assigneeName: clean(isC ? p.assigneeName : p.assignedName) || null,
    teamId: p.nocTeamId == null ? null : Number(p.nocTeamId),
    teamName: clean(p.nocTeamName) || null,
    level: clean(p.nocLevel) || null,
    requiredSkills: asArray(p.nocRequiredSkills),
    dueAt: clean(isC ? p.dueAt : p.slaDueAt) || null,
    createdAt: r.createdAt.toISOString(),
    requesterName: clean(isC ? p.requesterName : p.requesterName || p.senderName || p.sender),
    requesterEmail: clean(isC ? p.requesterEmail : p.requesterEmail || p.customerEmail || p.sender),
    company: clean(isC ? p.company : p.requesterCompany),
    routedAt: clean(p.nocRoutedAt) || null,
    lastAgentActivityAt: clean(p.nocLastAgentActivityAt) || null,
    escalationCount: Number(p.nocEscalationCount) || 0,
    mentionedAdmin: p.nocMentionedAdmin === true,
    portalUrl: portalTrackUrl(p.trackToken),
  };
}

export async function loadTicket(kind: Kind, id: number) {
  const r = await getRow(ENTITY[kind], id);
  return r ? { row: r, ticket: adapt(kind, r) } : undefined;
}

function withAssignee(kind: Kind, p: Payload, member: Row | null): Payload {
  const now = new Date().toISOString();
  if (kind === "complaint") {
    return { ...p, assigneeId: member?.id ?? null, assigneeName: member ? clean(member.payload.name) || clean(member.payload.email) : null, lastActivityAt: now };
  }
  return {
    ...p, assignedTo: member?.id ?? null, assignedName: member ? clean(member.payload.name) : null,
    assignedAt: member ? now : null, lastAction: member ? `Assigned to ${clean(member.payload.name)}` : "Assignment cleared", lastActionAt: now,
  };
}

/** Opt-in (NOC Setup): a brand-new member (NOC Agent) is given the default NOC level on first desk access. */
export async function autoLevelAgent(memberId: number, force = false): Promise<boolean> {
  const s = await getSettings();
  // On by default: every NOC Agent (role "member") starts on the first level (L1) unless an admin turned this off.
  if (!force && s.autoLevelNewAgents === false) return false;
  const key = clean(s.defaultLevelKey) || "l1";
  const levels = await getLevels();
  if (!levels.some((l) => l.key === key && l.active)) return false;
  const m = (await rows("team-member")).find((r) => r.id === memberId);
  if (!m || clean(m.payload.role) !== "member") return false;
  if (resolveAssignedNocLevel(m.payload.nocLevel, m.payload.levelKey)) return false;
  await saveRow("team-member", memberId, { ...m.payload, nocLevel: key });
  return true;
}

/* ------------------------------ agents ------------------------------ */
export type Agent = {
  id: number; name: string; email: string; role: string; levelKey: string | null; levelRank: number;
  designationId: number | null; designation: string; teamIds: number[]; skills: string[];
  availability: string; shiftStart: string; shiftEnd: string; managerId: number | null;
  portalAccess: boolean; notifyEmail: boolean; active: boolean; load: number;
  status: string; onDuty: boolean | null; platformOwner: boolean;
  languages?: string[]; timezone?: string; workNotes?: string;
};

export async function getAgents(): Promise<Agent[]> {
  const [members, levels, designations, tickets, complaints, duty] = await Promise.all([
    rows("team-member"), getLevels(), rows(E.designation), rows(ENTITY.ticket), rows(ENTITY.complaint), dutyMap(),
  ]);
  const rank = new Map(levels.map((l) => [l.key, l.rank]));
  const desName = new Map(designations.map((d) => [d.id, clean(d.payload.name)]));
  const load = new Map<number, number>();
  for (const [k, list] of [["ticket", tickets], ["complaint", complaints]] as const) {
    for (const r of list) {
      const t = adapt(k, r);
      if (t.open && t.assigneeId) load.set(t.assigneeId, (load.get(t.assigneeId) ?? 0) + 1);
    }
  }
  return members.map((m) => {
    const p = m.payload;
    const levelKey = resolveAssignedNocLevel(p.nocLevel, p.levelKey);
    const designationId = p.designationId == null || p.designationId === "" ? null : Number(p.designationId);
    return {
      id: m.id, name: clean(p.name) || clean(p.email), email: clean(p.email), role: clean(p.role) || "member", platformOwner: p.platformOwner === true,
      levelKey, levelRank: levelKey ? rank.get(levelKey) ?? 0 : 0,
      designationId,
      designation: (designationId != null ? desName.get(designationId) : "") || clean(p.designation),
      teamIds: Array.isArray(p.teamIds) ? p.teamIds.map(Number).filter(Boolean) : [],
      skills: asArray(p.skills),
      availability: (AVAILABILITY as readonly string[]).includes(clean(p.availability)) ? clean(p.availability) : "available",
      shiftStart: clean(p.shiftStart), shiftEnd: clean(p.shiftEnd),
      managerId: p.managerId == null || p.managerId === "" ? null : Number(p.managerId),
      portalAccess: p.portalAccess === true, notifyEmail: p.notifyEmail !== false,
      // Read-only members may view records but must never be selected for new NOC assignments.
      active: clean(p.role) !== "read_only_member" && !["inactive", "suspended", "disabled"].includes(clean(p.status)), load: load.get(m.id) ?? 0,
      status: clean(p.status) || "active",
      onDuty: duty.has(m.id) ? duty.get(m.id)!.onDuty : null,
      languages: asArray(p.languages), timezone: clean(p.timezone), workNotes: clean(p.workNotes),
    };
  });
}

function withinShift(a: Agent, now = new Date()): boolean {
  if (!a.shiftStart || !a.shiftEnd) return true;
  const toMin = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + (m || 0); };
  const cur = now.getHours() * 60 + now.getMinutes();
  const s = toMin(a.shiftStart), e = toMin(a.shiftEnd);
  return s <= e ? cur >= s && cur < e : cur >= s || cur < e; // overnight shifts
}

/** Candidate selection + scoring (skills, availability, workload, shift). */
export function pickAgent(
  agents: Agent[],
  opts: { levelRank: number; teamId: number | null; skills: string[]; maxLoad: number; exclude?: number[] },
): { agent: Agent; note: string } | null {
  const notes: string[] = [];
  const base = agents.filter((a) => a.active && a.levelKey && !(opts.exclude ?? []).includes(a.id) && ROUTABLE_STATES.has(a.availability));
  for (const rank of [...new Set(base.map((a) => a.levelRank).filter((r) => r >= opts.levelRank))].sort((a, b) => a - b)) {
    let pool = base.filter((a) => a.levelRank === rank);
    if (rank !== opts.levelRank) notes.push("no available agent at target level, used next higher level");
    if (opts.teamId != null) {
      const inTeam = pool.filter((a) => a.teamIds.includes(opts.teamId!));
      if (inTeam.length) pool = inTeam; else if (pool.length) notes.push("no NOC resource free, widened to other teams");
    }
    if (!pool.length) continue;
    const scored = pool.map((a) => {
      const matched = opts.skills.filter((s) => a.skills.some((x) => x.toLowerCase() === s.toLowerCase())).length;
      const skillScore = opts.skills.length ? (matched / opts.skills.length) * 100 : 0;
      const score = skillScore + (a.availability === "available" ? 30 : 0) - a.load * 5 - (a.load >= opts.maxLoad ? 200 : 0) - (withinShift(a) ? 0 : 80) - (a.onDuty === false ? 150 : 0) + (a.onDuty === true ? 20 : 0);
      return { a, score };
    });
    scored.sort((x, y) => y.score - x.score || x.a.load - y.a.load || x.a.id - y.a.id);
    return { agent: scored[0].a, note: notes.join("; ") };
  }
  return null;
}

/* ------------------------------- router ------------------------------- */
export type RouteResult = { routed: boolean; teamId: number | null; teamName: string | null; level: string | null; agentId: number | null; agentName: string | null; reason: string };

async function ruleMatch(rule: Row, t: NocTicket): Promise<boolean> {
  const m = (rule.payload.match ?? {}) as Payload;
  const pr = asArray(m.priorities); if (pr.length && !pr.includes(t.priority)) return false;
  const cat = asArray(m.categories); if (cat.length && !cat.map((c) => c.toLowerCase()).includes(t.category.toLowerCase())) return false;
  const src = asArray(m.sources); if (src.length && !src.map((c) => c.toLowerCase()).includes(t.source.toLowerCase())) return false;
  const kw = asArray(m.keywords).map((k) => k.toLowerCase());
  if (kw.length) { const hay = `${t.subject} ${t.body}`.toLowerCase(); if (!kw.some((k) => hay.includes(k))) return false; }
  const cust = asArray(m.customers).map((c) => c.toLowerCase());
  if (cust.length && !cust.some((c) => t.requesterEmail.toLowerCase().includes(c) || t.company.toLowerCase().includes(c))) return false;
  return true;
}

async function notifyAssignee(agent: Agent, t: NocTicket, why: string) {
  if (!agent.email || !agent.notifyEmail) return;
  try {
    const { sendSupportAlertEmail } = await import("./support-inbox");
    const origin = publicOrigin();
    const base = (process.env.APP_BASE_PATH || "").replace(/\/$/, "");
    const appUrl = origin ? `${origin}${base}/noc-operations` : null;
    const portalUrl = origin ? `${origin}${base}/portal` : null;
    const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    await sendSupportAlertEmail({
      to: [agent.email], fromName: `${(await orgSettings()).companyName} NOC`,
      subject: `[${t.priority.toUpperCase()}] ${t.ref}: ${t.subject}`,
      text: `${why}\n\nTicket ${t.ref} (${t.priority}) — ${t.subject}\nRequester: ${t.requesterName} ${t.requesterEmail}\n\nOpen the NOC Operations page to work on it.${portalButtonText(appUrl, "Open in app")}${portalButtonText(portalUrl, "Customer Portal")}`,
      html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1c2024"><p>${esc(why)}</p><p><strong>${esc(t.ref)}</strong> (${esc(t.priority)}) — ${esc(t.subject)}<br>Requester: ${esc(t.requesterName)} ${esc(t.requesterEmail)}</p>${portalButtonHtml(appUrl, "Open in app")}${portalButtonHtml(portalUrl, "Open Customer Portal")}</div>`,
    });
  } catch (err) { logger.warn({ err }, "assignee e-mail failed"); }
}

export async function notifyCurrentAssignee(kind: Kind, id: number, why: string): Promise<boolean> {
  const loaded = await loadTicket(kind, id);
  if (!loaded || !loaded.ticket.assigneeId) return false;
  const agent = (await getAgents()).find((a) => a.id === loaded.ticket.assigneeId && a.active);
  if (!agent) return false;
  await notifyAssignee(agent, loaded.ticket, why);
  await notifyMember(agent.id, `Customer update: ${loaded.ticket.ref}`, `${loaded.ticket.subject} — ${why}`.slice(0, 300), "/noc-operations");
  return true;
}

/** Apply team / level / agent to the SAME ticket and write the audit trail. */
export async function apply(kind: Kind, row: Row, to: { teamId: number | null; level: string | null; agent: Agent | null }, by: string, eventType: string, detail: string, extra: Payload = {}, opts: { notify?: boolean } = {}) {
  const teams = await rows(E.team);
  const teamName = to.teamId != null ? clean(teams.find((t) => t.id === to.teamId)?.payload.name) || null : null;
  const member = to.agent ? await getRow("team-member", to.agent.id) ?? null : null;
  const now = new Date().toISOString();
  let next: Payload = withAssignee(kind, row.payload, member);
  next = { ...next, nocTeamId: to.teamId, nocTeamName: teamName, nocLevel: to.level, nocRoutedAt: now, nocLastAgentActivityAt: now, ...extra };
  const saved = await saveRow(ENTITY[kind], row.id, next);
  await logEvent(kind, row.id, eventType, by, detail);
  if (to.agent && saved && opts.notify !== false) {
    void notifyAssignee(to.agent, adapt(kind, saved), detail);
    void notifyMember(to.agent.id, `Ticket assigned: ${adapt(kind, saved).ref}`, `${adapt(kind, saved).subject} — ${detail}`.slice(0, 300), "/noc-operations");
  }
  return saved ?? row;
}

/** THE router: every ticket goes through here. */
export async function routeTicket(kind: Kind, id: number, opts: { by?: string; force?: boolean; levelKey?: string | null; teamId?: number | null; skills?: string[] } = {}): Promise<RouteResult> {
  await ensureSeed();
  const loaded = await loadTicket(kind, id);
  if (!loaded) return { routed: false, teamId: null, teamName: null, level: null, agentId: null, agentName: null, reason: "Ticket not found" };
  const { row, ticket } = loaded;
  const by = opts.by ?? "Router";
  const [levels, settings, agents, ruleRows] = await Promise.all([getLevels(), getSettings(), getAgents(), rows(E.rule)]);
  const activeLevels = levels.filter((l) => l.active);
  const lvl = (k: string | null | undefined) => activeLevels.find((l) => l.key === k);

  let levelKey: string | null = opts.levelKey ?? null;
  let teamId: number | null = opts.teamId ?? null;
  let skills = [...new Set([...(opts.skills ?? []), ...ticket.requiredSkills])];
  const reasons: string[] = [];
  if (!opts.levelKey || opts.teamId === undefined) {
    const rules = ruleRows.filter((r) => r.payload.active !== false).sort((a, b) => (Number(a.payload.order) || 0) - (Number(b.payload.order) || 0));
    for (const rule of rules) {
      if (await ruleMatch(rule, ticket)) {
        const act = (rule.payload.action ?? {}) as Payload;
        if (!levelKey && clean(act.levelKey)) levelKey = clean(act.levelKey);
        if (teamId == null && act.teamId) teamId = Number(act.teamId);
        skills = [...new Set([...skills, ...asArray(act.skills)])];
        reasons.push(`rule "${clean(rule.payload.name)}"`);
        break;
      }
    }
  }
  if (!levelKey) { levelKey = clean(settings.defaultLevelKey) || activeLevels[0]?.key || null; reasons.push("default level"); }
  if (teamId == null && settings.defaultTeamId) { teamId = Number(settings.defaultTeamId); reasons.push("default team"); }
  const target = lvl(levelKey) ?? activeLevels[0];
  if (!target) return { routed: false, teamId, teamName: null, level: null, agentId: null, agentName: null, reason: "No NOC levels configured" };

  // Keep an existing eligible assignment instead of shuffling the ticket.
  let agent: Agent | null = null;
  let note = "";
  const current = ticket.assigneeId ? agents.find((a) => a.id === ticket.assigneeId) : undefined;
  if (!opts.force && current && current.active && current.levelRank === target.rank && ROUTABLE_STATES.has(current.availability)) { agent = current; reasons.push("kept existing assignment"); }
  if (!agent) {
    const picked = pickAgent(agents, { levelRank: target.rank, teamId, skills, maxLoad: Number(settings.maxLoad) || 15 });
    agent = picked?.agent ?? null;
    note = picked?.note ?? "";
  }
  const finalLevel = agent?.levelKey ?? target.key;
  const reason = [...reasons, note].filter(Boolean).join("; ") || "routed";
  const saved = await apply(kind, row, { teamId, level: finalLevel, agent }, by, "Ticket routed",
    `${agent ? `→ ${agent.name} (${finalLevel})` : `→ queue ${finalLevel} (no available agent)`} · ${reason}`,
    { nocRequiredSkills: skills, nocRouteReason: reason });
  const view = adapt(kind, saved);
  return { routed: true, teamId, teamName: view.teamName, level: finalLevel, agentId: agent?.id ?? null, agentName: agent?.name ?? null, reason };
}

/* ----------------------------- escalation ----------------------------- */
export type EscTarget = { type: "next" | "level" | "agent" | "team" | "admin" | "super_admin" | "cloud_admin"; levelKey?: string; agentId?: number; teamId?: number };

export async function escalateTicket(kind: Kind, id: number, target: EscTarget, opts: { by: string; reason?: string; auto?: boolean; allowDown?: boolean }) {
  const loaded = await loadTicket(kind, id);
  if (!loaded) throw new Error("Ticket not found.");
  const { row, ticket } = loaded;
  const levels = (await getLevels()).filter((l) => l.active);
  const cur = levels.find((l) => l.key === ticket.level);
  const curRank = cur?.rank ?? 0;
  const why = `${opts.auto ? "Automatic: " : ""}${opts.reason ?? ""}`.trim();

  if (target.type === "admin" || target.type === "super_admin" || target.type === "cloud_admin") {
    const wantedRole = target.type === "admin" ? "admin" : target.type === "super_admin" ? "super_admin" : "superadmin";
    const recipients = (await getAgents()).filter((a) => a.active && a.role === wantedRole && a.email);
    const roleLabel = target.type === "admin" ? "Admin / Operations Manager" : target.type === "super_admin" ? "Super Admin" : "Cloud Administrator";
    const targetAgent = recipients.sort((a, b) => a.load - b.load || a.id - b.id)[0] ?? null;
    const nextLevel = target.type === "admin" ? "manager" : target.type === "super_admin" ? "senior_manager" : "cloud_admin";
    if (!targetAgent && target.type !== "cloud_admin") throw new Error(`No active ${roleLabel} is configured.`);
    const saved = await apply(kind, row, {
      teamId: ticket.teamId,
      level: nextLevel,
      agent: targetAgent,
    }, opts.by, `Escalated to ${roleLabel}`, `${opts.by} escalated ${ticket.ref} to ${roleLabel}${why ? ` — ${why}` : ""}`, {
      nocEscalationCount: ticket.escalationCount + 1,
      nocMentionedAdmin: target.type !== "cloud_admin" ? false : ticket.mentionedAdmin,
      nocEscalationTarget: target.type,
    });
    return adapt(kind, saved);
  }

  let toLevel: Level | undefined;
  let agent: Agent | null = null;
  let teamId: number | null = ticket.teamId;
  const agents = await getAgents();
  if (target.type === "agent") {
    agent = agents.find((a) => a.id === target.agentId && a.active) ?? null;
    if (!agent) throw new Error("Choose an active agent.");
    toLevel = levels.find((l) => l.key === agent!.levelKey);
  } else if (target.type === "team") {
    teamId = target.teamId ?? null;
    toLevel = cur ?? levels[0];
  } else if (target.type === "level") {
    toLevel = levels.find((l) => l.key === target.levelKey);
  } else {
    toLevel = levels.find((l) => l.rank > curRank);
  }
  if (!toLevel && target.type === "next") {
    // Top of the NOC ladder: the Cloud Administrator takes the ticket (same ticket, full history kept).
    const cloud = (await getAgents()).filter((a) => a.role === "superadmin" && a.active).sort((a, b) => a.load - b.load)[0];
    if (!cloud) throw new Error("This ticket is already at the highest level and no Cloud Administrator account exists.");
    const saved = await apply(kind, row, { teamId: ticket.teamId, level: "cloud_admin", agent: cloud }, opts.by, `Escalated ${ticket.level ?? "unrouted"} → Cloud Administrator`,
      `assigned ${cloud.name}${why ? ` · ${why}` : ""}`, { nocEscalationCount: ticket.escalationCount + 1 });
    return adapt(kind, saved);
  }
  if (!toLevel && target.type !== "team") throw new Error("Choose a valid level.");
  if (toLevel && target.type !== "team" && toLevel.rank <= curRank && !opts.allowDown && target.type !== "agent")
    throw new Error("Escalation must move the ticket to a higher level.");

  let chosen = agent;
  if (!chosen && toLevel) {
    const settings = await getSettings();
    chosen = pickAgent(agents, { levelRank: toLevel.rank, teamId, skills: ticket.requiredSkills, maxLoad: Number(settings.maxLoad) || 15, exclude: ticket.assigneeId ? [ticket.assigneeId] : [] })?.agent ?? null;
  }
  const from = ticket.level ?? "unrouted";
  const to = chosen?.levelKey ?? toLevel?.key ?? null;
  const saved = await apply(kind, row, { teamId, level: to, agent: chosen }, opts.by, `Escalated ${from} → ${to ?? "?"}`,
    `${chosen ? `assigned ${chosen.name}` : "queued, no available agent"}${why ? ` · ${why}` : ""}`,
    { nocEscalationCount: ticket.escalationCount + 1 });
  return adapt(kind, saved);
}

export async function deescalateTicket(kind: Kind, id: number, by: string) {
  const loaded = await loadTicket(kind, id);
  if (!loaded) throw new Error("Ticket not found.");
  const levels = (await getLevels()).filter((l) => l.active);
  const rank = levels.find((l) => l.key === loaded.ticket.level)?.rank ?? 0;
  const lower = [...levels].reverse().find((l) => l.rank < rank);
  if (!lower) throw new Error("This ticket is already at the lowest level.");
  return escalateTicket(kind, id, { type: "level", levelKey: lower.key }, { by, reason: "De-escalated by management", allowDown: true });
}

/** Management override: any combination of team / level / agent / priority. */
export async function overrideTicket(kind: Kind, id: number, o: { teamId?: number | null; levelKey?: string | null; agentId?: number | null; priority?: string }, by: string) {
  const loaded = await loadTicket(kind, id);
  if (!loaded) throw new Error("Ticket not found.");
  const { row, ticket } = loaded;
  const agents = await getAgents();
  const levels = await getLevels();
  const agent = o.agentId ? agents.find((a) => a.id === o.agentId && a.active) ?? null : null;
  if (o.agentId && !agent) throw new Error("Choose an active agent.");
  const level = o.levelKey ?? agent?.levelKey ?? ticket.level;
  if (o.levelKey && !levels.some((l) => l.key === o.levelKey)) throw new Error("Unknown level.");
  const teamId = o.teamId === undefined ? ticket.teamId : o.teamId;
  let payload = row.payload;
  if (o.priority) {
    const p = normPriority(o.priority);
    payload = { ...payload, priority: kind === "complaint" ? p : p };
    if (kind === "ticket" && clean(payload.slaDueSource) === "auto") {
      const due = slaDueFor(ticket.createdAt, p, TICKET_SLA);
      if (due) payload = { ...payload, slaDueAt: due };
    }
    await logEvent(kind, id, "Priority changed", by, `${ticket.priority} → ${p}`);
  }
  const keepAgent = o.agentId === undefined ? (ticket.assigneeId ? agents.find((a) => a.id === ticket.assigneeId) ?? null : null) : agent;
  const saved = await apply(kind, { ...row, payload }, { teamId, level, agent: keepAgent }, by, "Management override",
    `team=${teamId ?? "—"} level=${level ?? "—"} agent=${keepAgent?.name ?? "unassigned"}`);
  return adapt(kind, saved);
}

/** Records that a person worked on the ticket (resets the inactivity clock). */
export async function touchAgentActivity(kind: Kind, id: number) {
  try {
    const r = await getRow(ENTITY[kind], id);
    if (r) await saveRow(ENTITY[kind], id, { ...r.payload, nocLastAgentActivityAt: new Date().toISOString() });
  } catch { /* best effort */ }
}

/** What the next sweep would escalate (no writes). Shared by the sweep itself and by the dry-run preview. */
type DueEscalation = { kind: Kind; row: Row; ticket: NocTicket; rule: Row; target: EscTarget; key: string };

async function collectDueEscalations(now: number): Promise<DueEscalation[]> {
  const settings = await getSettings();
  if (settings.autoEscalation === false) return [];
  const rules = (await rows(E.esc)).filter((r) => r.payload.active !== false);
  if (!rules.length) return [];
  const out: DueEscalation[] = [];
  for (const kind of ["ticket", "complaint"] as const) {
    for (const row of await rows(ENTITY[kind])) {
      const t = adapt(kind, row);
      if (!t.open || !t.level) continue;
      // The ball is in the customer's court: nobody is "inactive" and the SLA clock is paused.
      if (clean(row.payload.managementStatus) === "Pending" && clean(row.payload.pendingReason).toLowerCase().includes("waiting for customer")) continue;
      const done = new Set(asArray(row.payload.nocAutoKeys));
      for (const rule of rules) {
        const trig = (rule.payload.trigger ?? {}) as Payload;
        const key = `${rule.id}@${t.level}`;
        if (done.has(key)) continue;
        const facts = { level: t.level, priority: t.priority, createdAt: t.createdAt, dueAt: t.dueAt, routedAt: t.routedAt, lastAgentActivityAt: t.lastAgentActivityAt };
        if (!triggerFires(trig, facts, now)) continue;
        const tg = (rule.payload.target ?? {}) as Payload;
        const target: EscTarget =
          clean(tg.kind) === "level" ? { type: "level", levelKey: clean(tg.levelKey) } :
          clean(tg.kind) === "team" ? { type: "team", teamId: Number(tg.teamId) } :
          clean(tg.kind) === "agent" ? { type: "agent", agentId: Number(tg.agentId) } :
          clean(tg.kind) === "admin" ? { type: "admin" } : { type: "next" };
        out.push({ kind, row, ticket: t, rule, target, key });
        break; // one escalation per ticket per sweep
      }
    }
  }
  return out;
}

/** Periodic job: inactivity, SLA-percent and SLA-breach escalation rules. Safe to run repeatedly. */
export async function runAutoEscalation(): Promise<number> {
  await ensureSeed();
  let count = 0;
  for (const d of await collectDueEscalations(Date.now())) {
    try {
      const fresh = await getRow(ENTITY[d.kind], d.row.id);
      if (fresh) await saveRow(ENTITY[d.kind], d.row.id, { ...fresh.payload, nocAutoKeys: [...asArray(fresh.payload.nocAutoKeys), d.key] });
      await escalateTicket(d.kind, d.row.id, d.target, { by: "Escalation rule", reason: clean(d.rule.payload.name), auto: true });
      count += 1;
    } catch (err) {
      logger.warn({ err: err instanceof Error ? err.message : err, ticket: d.row.id }, "auto-escalation skipped");
    }
  }
  return count;
}

/** Dry run: the tickets the next sweep (within a minute) would escalate, and why. Changes nothing. */
export async function previewAutoEscalation() {
  await ensureSeed();
  return (await collectDueEscalations(Date.now())).map((d) => ({
    kind: d.kind, id: d.row.id, ref: d.ticket.ref, subject: d.ticket.subject, level: d.ticket.level, rule: clean(d.rule.payload.name),
    target: d.target.type === "next" ? "next level" : d.target.type === "level" ? `level ${d.target.levelKey}` : d.target.type,
  }));
}

/**
 * Adds the recommended escalation ladder (lib/escalation-ladder.ts). Idempotent: a rule whose name already exists is skipped.
 * With replaceLegacy the factory rule "SLA breached -> Operations Manager" is switched off (not deleted), because it would skip the ladder.
 */
export async function installLadderPreset(opts: { replaceLegacy?: boolean } = {}) {
  await ensureSeed();
  const levels = (await getLevels()).filter((l) => l.active).sort((a, b) => a.rank - b.rank);
  const wanted = ladderPreset(levels.map((l) => l.key));
  const existing = await rows(E.esc);
  const have = new Set(existing.map((r) => clean(r.payload.name).toLowerCase()));
  const added: string[] = [], skipped: string[] = [], deactivated: string[] = [];
  for (const rule of wanted) {
    if (have.has(rule.name.toLowerCase())) { skipped.push(rule.name); continue; }
    await insertRow(E.esc, rule as unknown as Payload);
    added.push(rule.name);
  }
  if (opts.replaceLegacy !== false) {
    for (const r of existing) {
      if (r.payload.active !== false && isLegacySlaJump(r.payload)) {
        await saveRow(E.esc, r.id, { ...r.payload, active: false });
        deactivated.push(clean(r.payload.name));
      }
    }
  }
  return { added, skipped, deactivated };
}

/**
 * Periodic job: nudges people who have not acknowledged an escalation (up to 3 times, spaced by ticket
 * priority) and, if all are ignored, tells the sender once so they can choose someone else. Safe to repeat.
 */
export async function runEscalationAckReminders(): Promise<number> {
  let sent = 0;
  const now = Date.now();
  for (const row of await rows("noc-escalation")) {
    const p = row.payload;
    // Old, long-forgotten escalations are not revived into a burst of reminders.
    if (now - new Date(row.createdAt).getTime() > 3 * 24 * 3_600_000) continue;
    const action = ackAction({ status: p.status, priority: p.priority, createdAt: row.createdAt, reminders: p.reminders, lastRemindedAt: p.lastRemindedAt, senderTold: p.senderTold }, now);
    if (action === "none") continue;
    const ref = clean(p.ticketRef);
    const iso = new Date(now).toISOString();
    if (action === "remind") {
      const n = (Number(p.reminders) || 0) + 1;
      if (Number(p.toId)) await notifyMember(Number(p.toId), `Reminder ${n}/3: escalation ${ref} is waiting`, `${clean(p.fromName)} escalated ${ref} to you and it is not acknowledged yet. Open Escalations and press Acknowledge.`, "/escalations");
      await saveRow("noc-escalation", row.id, { ...p, reminders: n, lastRemindedAt: iso });
      sent += 1;
    } else {
      if (Number(p.fromId)) await notifyMember(Number(p.fromId), `No answer on escalation ${ref}`, `${clean(p.toName)} has not acknowledged ${ref} after 3 reminders. Consider escalating to someone else.`, "/escalations");
      await saveRow("noc-escalation", row.id, { ...p, senderTold: true, senderToldAt: iso });
      sent += 1;
    }
  }
  return sent;
}

/** Periodic job: warns the assignee once when a ticket is close to its due time, and once more when it is missed. */
export async function runSlaWatch(): Promise<number> {
  let sent = 0;
  const now = Date.now();
  for (const kind of ["ticket", "complaint"] as Kind[]) {
    for (const row of await rows(ENTITY[kind])) {
      const t = adapt(kind, row);
      const action = slaAction({ open: t.open, dueAt: t.dueAt, createdAt: t.createdAt, assigneeId: t.assigneeId, warnedAt: row.payload.slaWarnedAt, breachedAt: row.payload.slaBreachedAt }, now);
      if (action === "none" || !t.assigneeId || !t.dueAt) continue;
      const msg = slaMessage(action, t.ref, t.subject, t.dueAt, now);
      await notifyMember(t.assigneeId, msg.title, msg.body, kind === "ticket" ? "/tickets" : "/complaints");
      const iso = new Date(now).toISOString();
      await saveRow(ENTITY[kind], row.id, { ...row.payload, ...(action === "warn" ? { slaWarnedAt: iso } : { slaWarnedAt: row.payload.slaWarnedAt ?? iso, slaBreachedAt: iso }) });
      sent += 1;
    }
  }
  return sent;
}

/* ----------------------------- AI triage ----------------------------- */
const NOT_TRIAGED = new Set(["alarm", "internal", "monitoring"]);
let triageHits: number[] = [];
const triageAllowed = (now: number): boolean => {
  triageHits = triageHits.filter((t) => now - t < 60_000);
  if (triageHits.length >= 30) return false; // at most 30 AI calls a minute
  triageHits.push(now);
  return true;
};

/** Writes category / priority / skills into a ticket payload. A changed priority moves an automatic SLA time with it. */
function withTriageFields(p: Payload, createdAt: string, fields: { category?: string; priority?: string; skills?: string[] }): Payload {
  const next: Payload = { ...p };
  if (fields.category) next.category = fields.category;
  if (fields.skills?.length) next.nocRequiredSkills = fields.skills;
  if (fields.priority) {
    next.priority = fields.priority;
    if (clean(p.slaDueSource) === "auto") {
      const due = slaDueFor(createdAt, fields.priority, TICKET_SLA);
      if (due) next.slaDueAt = due;
    }
  }
  return next;
}

/**
 * Asks the AI about one ticket and stores the answer on it (payload.aiTriage). Never throws, never sends anything to the customer.
 * apply: also writes the cautious part of the answer (see autoApplyPlan). force: ignore the on/off switch (used by "try it").
 */
export async function runAiTriage(ticketId: number, opts: { apply?: boolean; force?: boolean } = {}): Promise<Triage | null> {
  try {
    if (!opts.force && (await getSettings()).aiTriage !== true) return null;
    const row = await getRow(ENTITY.ticket, ticketId);
    if (!row || row.payload.aiTriage) return null;
    const t = adapt("ticket", row);
    if (NOT_TRIAGED.has(t.source.toLowerCase()) || (!t.subject.trim() && !t.body.trim())) return null;
    if (!triageAllowed(Date.now())) return null;
    const skills = (await rows(E.skill)).filter((r) => r.payload.active !== false).map((r) => clean(r.payload.name)).filter(Boolean);
    const articles = (await rows("kb-article")).filter((r) => r.payload.published === true).map((r) => r.payload as unknown as Article);
    const kb = searchArticles(articles, `${t.subject} ${t.body.slice(0, 400)}`, 3).map((a) => ({ title: a.title, snippet: a.body.slice(0, 300) }));
    const firstName = t.requesterName.split(" ")[0] ?? "";
    // Paid AI when a key is set; otherwise (or when it fails) the free built-in Support Brain, in the customer's language.
    let result: Triage | null = null;
    let engine: "ai" | "local" = "ai";
    let extra: Record<string, unknown> = {};
    if (triageEnabled()) {
      const { system, prompt } = buildTriagePrompt({ subject: t.subject, body: t.body, firstName, knownSkills: skills, kb });
      result = parseTriage(await triageLLM(system, prompt), skills);
    }
    if (!result) {
      const learned = (await rows("support-brain-learned")).map((r): BrainDoc => ({ id: `L${r.id}`, source: "learned", title: clean(r.payload.question), body: clean(r.payload.text) }));
      const docs: BrainDoc[] = [...articles.map((a, n): BrainDoc => ({ id: n, source: "kb", title: a.title, body: a.body, keywords: a.keywords })), ...learned];
      const local = localTriage({ subject: t.subject, body: t.body, firstName, knownSkills: skills, docs });
      result = local.triage; engine = "local";
      extra = { lang: local.lang, sentiment: local.sentiment, reasons: local.analysis.reasons, ...(local.hit ? { kb: [local.hit.doc.title] } : {}) };
    }
    if (!result) {
      await saveRow(ENTITY.ticket, ticketId, { ...row.payload, aiTriageFailAt: new Date().toISOString() });
      return null;
    }
    const plan = opts.apply ? autoApplyPlan(result, { category: t.category, priority: t.priority, skills: t.requiredSkills }) : {};
    const applied = Object.keys(plan);
    const fresh = (await getRow(ENTITY.ticket, ticketId)) ?? row;
    await saveRow(ENTITY.ticket, ticketId, {
      ...withTriageFields(fresh.payload, t.createdAt, plan),
      aiTriage: { ...result, kb: kb.map((k) => k.title), at: new Date().toISOString(), model: engine === "ai" ? triageModel() : "built-in", engine, applied, ...extra },
    });
    await logEvent("ticket", ticketId, "AI triage", "AI", `${result.category} · ${result.priority} · ${Math.round(result.confidence * 100)}% · ${result.summary}${applied.length ? ` · applied: ${applied.join(", ")}` : " · suggestion only"}`);
    return result;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, ticketId }, "AI triage skipped");
    return null;
  }
}

/** A person pressed "Apply": category, priority and skills from the stored suggestion go onto the ticket. */
export async function applyAiTriage(ticketId: number, by: string): Promise<{ applied: string[] } | null> {
  const row = await getRow(ENTITY.ticket, ticketId);
  const ai = row?.payload.aiTriage as Partial<Triage> | undefined;
  if (!row || !ai?.category) return null;
  const t = adapt("ticket", row);
  const priority = ["low", "medium", "high", "urgent"].includes(clean(ai.priority)) ? clean(ai.priority) : undefined;
  const skills = Array.isArray(ai.skills) ? ai.skills.map(clean).filter(Boolean) : [];
  const applied = ["category", ...(priority ? ["priority"] : []), ...(skills.length ? ["skills"] : [])];
  await saveRow(ENTITY.ticket, ticketId, {
    ...withTriageFields(row.payload, t.createdAt, { category: clean(ai.category), priority, skills }),
    aiTriage: { ...ai, applied, appliedBy: by, appliedAt: new Date().toISOString() },
  });
  await logEvent("ticket", ticketId, "AI suggestion applied", by, `${clean(ai.category)}${priority ? ` · ${priority}` : ""}`);
  return { applied };
}

/** The latest tickets that have an AI suggestion. */
export async function recentAiTriage(limit = 25) {
  const out: Array<{ id: number; ref: string; subject: string; at: string; current: { category: string; priority: string }; ai: Payload }> = [];
  for (const row of await rows(ENTITY.ticket)) {
    const ai = row.payload.aiTriage as Payload | undefined;
    if (!ai || typeof ai !== "object") continue;
    const t = adapt("ticket", row);
    out.push({ id: row.id, ref: t.ref, subject: t.subject, at: clean(ai.at), current: { category: t.category, priority: t.priority }, ai });
  }
  return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, limit);
}

/** "Try it": triage up to n of the newest open tickets that have no suggestion yet (suggestions only). */
export async function runRecentAiTriage(n = 5): Promise<{ done: number }> {
  let done = 0;
  for (const row of await rows(ENTITY.ticket)) {
    if (done >= n) break;
    if (row.payload.aiTriage || !adapt("ticket", row).open) continue;
    if (await runAiTriage(row.id, { force: true })) done += 1;
  }
  return { done };
}

/* ----------------------- customer follow-up chaser ----------------------- */
type DueChase = { row: Row; ticket: NocTicket; action: Exclude<ChaseAction, "none"> };

async function collectDueChases(now: number): Promise<DueChase[]> {
  const policy = chasePolicy(await getSettings());
  if (!policy.enabled) return [];
  const out: DueChase[] = [];
  for (const row of await rows(ENTITY.ticket)) {
    const t = adapt("ticket", row);
    if (!t.open) continue;
    const p = row.payload;
    const action = chaseAction({
      open: t.open, managementStatus: clean(p.managementStatus), pendingReason: clean(p.pendingReason), pendingSince: clean(p.pendingSince) || null,
      lastCustomerReplyAt: clean(p.lastCustomerReplyAt) || null, chaseFor: clean(p.chaseFor) || null, chaseCount: Number(p.chaseCount) || 0,
      lastChaseAt: clean(p.lastChaseAt) || null, lastFailAt: clean(p.chaseFailAt) || null, requesterEmail: t.requesterEmail, source: t.source,
    }, policy, now);
    if (action !== "none") out.push({ row, ticket: t, action });
  }
  return out;
}

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

async function executeChase(d: DueChase): Promise<boolean> {
  const fresh = await getRow(ENTITY.ticket, d.row.id);
  if (!fresh) return false;
  const p = fresh.payload;
  const policy = chasePolicy(await getSettings());
  const nowIso = new Date().toISOString();
  const pendingSince = clean(p.pendingSince);
  const count = clean(p.chaseFor) === pendingSince ? Number(p.chaseCount) || 0 : 0;
  const msg = chaseMessage(d.action, { name: d.ticket.requesterName, ref: d.ticket.ref, subject: d.ticket.subject,
    daysLeft: d.action === "remind1" ? (policy.closeHours - policy.firstHours) / 24 : (policy.closeHours - policy.secondHours) / 24 });
  let token = String(p.trackToken ?? "").trim();
  if (!/^[a-f0-9]{48}$/i.test(token)) token = newPortalTrackToken();
  const { sendSupportEmailReply } = await import("./support-inbox");
  const sent = await sendSupportEmailReply({
    to: d.ticket.requesterEmail, subject: msg.subject, body: msg.body, portalUrl: portalTrackUrl(token),
    html: `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:22px;color:#202124">${escHtml(msg.body).replace(/\n/g, "<br>")}</div>`,
  }).catch(() => ({ ok: false, message: "send failed" }));
  const activity = (action: string, extra: Payload) => insertRow("ticket-activity", { ticketId: d.row.id, timestamp: nowIso, actorId: null, actorName: "Auto follow-up", actorRole: "system", action, ...extra });

  if (d.action === "close") {
    await saveRow(ENTITY.ticket, d.row.id, {
      ...p, trackToken: token, status: "resolved", managementStatus: "Resolved", progressStage: "Resolved", progressPercent: 100, pendingSince: null,
      resolvedAt: nowIso, resolvedBy: null, resolvedByName: "Auto follow-up", resolutionCategory: "Other",
      resolutionSummary: `Closed automatically: no reply from the customer after ${Math.round(policy.closeHours / 24)} days of waiting.`,
      lastAction: "Closed automatically (no customer reply)", lastActionAt: nowIso, chaseFor: pendingSince, chaseCount: count + 1, lastChaseAt: nowIso,
    });
    await logEvent("ticket", d.row.id, "Closed automatically", "Auto follow-up", sent.ok ? "no customer reply; closing notice e-mailed" : "no customer reply; closing notice could not be e-mailed");
    await activity("Status changed", { oldValue: "Pending", newValue: "Resolved", note: "Closed automatically: no customer reply" });
    return true;
  }
  if (!sent.ok) {
    await saveRow(ENTITY.ticket, d.row.id, { ...p, chaseFailAt: nowIso });
    logger.warn({ ticket: d.row.id, why: sent.message }, "customer reminder could not be sent; will retry in 30 minutes");
    return false;
  }
  await saveRow(ENTITY.ticket, d.row.id, { ...p, trackToken: token, chaseFor: pendingSince, chaseCount: count + 1, lastChaseAt: nowIso, chaseFailAt: null });
  const label = d.action === "remind1" ? "Reminder 1 sent to customer" : "Final reminder sent to customer";
  await logEvent("ticket", d.row.id, label, "Auto follow-up", d.ticket.requesterEmail);
  await activity(label, { newValue: d.ticket.requesterEmail });
  return true;
}

/** Periodic job: reminders and auto-close for tickets waiting for the customer. Off until settings.autoChase is on. At most 20 tickets per run. */
export async function runAutoChase(): Promise<number> {
  await ensureSeed();
  let n = 0;
  for (const d of (await collectDueChases(Date.now())).slice(0, 20)) {
    try { if (await executeChase(d)) n += 1; } catch (err) { logger.warn({ err: err instanceof Error ? err.message : err, ticket: d.row.id }, "auto follow-up skipped"); }
  }
  return n;
}

/** Dry run: what the next run would do. Changes nothing. */
export async function previewAutoChase() {
  await ensureSeed();
  return (await collectDueChases(Date.now())).map((d) => ({ id: d.row.id, ref: d.ticket.ref, subject: d.ticket.subject, to: d.ticket.requesterEmail, action: d.action }));
}

let timer: NodeJS.Timeout | null = null;
export function isAutoEscalationRunning() { return timer !== null; }
export function startAutoEscalation() {
  if (timer) return;
  void getSettings().then((s) => setMailboxFlag(s.agentsCanEditMailbox === true)).catch(() => undefined);
  timer = setInterval(() => {
    runAutoEscalation().catch((err) => logger.error({ err }, "auto-escalation failed"));
    runEscalationAckReminders().catch((err) => logger.error({ err }, "escalation reminders failed"));
    runSlaWatch().catch((err) => logger.error({ err }, "SLA watch failed"));
    runAutoChase().catch((err) => logger.error({ err }, "auto follow-up failed"));
  }, 60_000);
  timer.unref?.();
}

/* ------------------------ creation hook + auto reply ------------------------ */
const fill = (tpl: string, t: NocTicket) =>
  tpl.replace(/{{\s*ref\s*}}/g, t.ref).replace(/{{\s*name\s*}}/g, t.requesterName || "there").replace(/{{\s*subject\s*}}/g, t.subject);

/** Sends the acknowledgement e-mail. Never routes or assigns anything. */
export async function sendAutoReply(kind: Kind, id: number, by = "Auto reply"): Promise<boolean> {
  const loaded = await loadTicket(kind, id);
  if (!loaded) return false;
  const { row, ticket } = loaded;
  if (row.payload.nocAutoReplySentAt || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ticket.requesterEmail)) return false;
  const s = await getSettings();
  try {
    let body = fill(clean(s.autoReplyBody), ticket);
    let html: string | undefined;
    let portalToken = String(row.payload.trackToken ?? "").trim();
    if (!/^[a-f0-9]{48}$/i.test(portalToken)) {
      portalToken = newPortalTrackToken();
      await saveRow(ENTITY[kind], id, { ...row.payload, trackToken: portalToken });
    }
    const portalUrl = portalTrackUrl(portalToken);
    html = `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:22px;color:#202124">${body.replace(/\n/g, "<br>")}</div>`;
    const { sendSupportEmailReply } = await import("./support-inbox");
    const r = await sendSupportEmailReply({ to: ticket.requesterEmail, subject: fill(clean(s.autoReplySubject), ticket), body, html, portalUrl });
    if (!r.ok) return false;
    await saveRow(ENTITY[kind], id, { ...row.payload, nocAutoReplySentAt: new Date().toISOString() });
    await logEvent(kind, id, "Auto reply sent", by);
    return true;
  } catch { return false; }
}

/** Customer identification for e-mail tickets: find or create the customer record and link it. */
async function linkCustomer(ticketId: number) {
  const r = await getRow(ENTITY.ticket, ticketId);
  if (!r || r.payload.customerId) return;
  const t = adapt("ticket", r);
  const m = /[^\s<>"']+@[^\s<>"']+\.[^\s<>"']+/.exec(t.requesterEmail);
  if (!m) return;
  const email = m[0].toLowerCase();
  const members = await rows("team-member");
  if (members.some((x) => clean(x.payload.email).toLowerCase() === email)) return; // staff, not a customer
  const all = await rows("portal-customer");
  let c = all.find((x) => clean(x.payload.email).toLowerCase() === email);
  if (!c) c = await insertRow("portal-customer", { type: "customer", name: t.requesterName.replace(/<.*$/, "").trim() || email, email, company: "", phone: "", notes: "" });
  await saveRow(ENTITY.ticket, ticketId, { ...r.payload, customerId: c.id });
}

const TICKET_SLA = slaHoursFromEnv(process.env);

/**
 * Gives a ticket its SLA due time (created + hours for its priority) unless it already has one.
 * Tickets never had one, so SLA warnings, breach counts and the SLA escalation rules saw nothing on them.
 */
export async function stampSlaDue(ticketId: number): Promise<boolean> {
  try {
    const row = await getRow(ENTITY.ticket, ticketId);
    if (!row || clean(row.payload.slaDueAt)) return false;
    const due = slaDueFor(row.createdAt.toISOString(), normPriority(row.payload.priority), TICKET_SLA);
    if (!due) return false;
    await saveRow(ENTITY.ticket, ticketId, { ...row.payload, slaDueAt: due, slaDueSource: "auto" });
    return true;
  } catch (err) {
    logger.warn({ err: err instanceof Error ? err.message : err, ticketId }, "could not set the SLA time");
    return false;
  }
}

/** Sets the SLA due time on tickets that are still open and were created in the last `days` days (1 to 30). */
export async function backfillSlaDue(days = 3): Promise<{ stamped: number; scanned: number }> {
  const since = Date.now() - Math.max(1, Math.min(30, Math.floor(Number(days)) || 3)) * 86_400_000;
  let stamped = 0, scanned = 0;
  for (const row of await rows(ENTITY.ticket)) {
    if (row.createdAt.getTime() < since) continue;
    if (!adapt("ticket", row).open || clean(row.payload.slaDueAt)) continue;
    scanned += 1;
    if (await stampSlaDue(row.id)) stamped += 1;
  }
  return { stamped, scanned };
}

/** Customer → ticket → [auto reply] → MANDATORY router. Never throws. */
export async function afterTicketCreated(kind: Kind, id: number, via = "email") {
  try {
    await ensureSeed();
    await logEvent(kind, id, via === "email" ? "Email received · ticket created" : "Ticket created", via);
    if (kind === "ticket") await linkCustomer(id);
    if (kind === "ticket") await stampSlaDue(id);
    const s = await getSettings();
    if (kind === "ticket" && clean(s.autoReplyMode) === "automatic") await sendAutoReply(kind, id);
    if (kind === "ticket" && s.aiTriage === true && s.aiTriageAutoApply === true) await runAiTriage(id, { apply: true });
    await routeTicket(kind, id, { by: "Router" });
    if (kind === "ticket") void runAiTriage(id); // suggestions only; does nothing when already done or switched off
  } catch (err) {
    logger.error({ err, kind, id }, "NOC routing failed");
  }
}

/* ------------------------------- dashboard ------------------------------- */
export async function buildDashboard(scope: { all: boolean; memberId: number; teamIds: number[] }) {
  const [levels, agents, teams, tickets, complaints] = await Promise.all([getLevels(), getAgents(), rows(E.team), rows(ENTITY.ticket), rows(ENTITY.complaint)]);
  const all = [...tickets.map((r) => adapt("ticket", r)), ...complaints.map((r) => adapt("complaint", r))]
    .filter((t) => scope.all || t.assigneeId === scope.memberId || (t.teamId != null && scope.teamIds.includes(t.teamId)) || (!t.assigneeId && t.teamId == null));
  const open = all.filter((t) => t.open);
  const now = Date.now();
  const sla = (t: NocTicket) => (t.dueAt ? Date.parse(t.dueAt) - now : null);
  const rankOf = new Map(levels.map((l) => [l.key, l.rank]));
  const mgmtRank = levels.find((l) => l.key === "manager")?.rank ?? 99;
  const byPriority: Record<string, number> = { urgent: 0, high: 0, medium: 0, low: 0 };
  for (const t of open) byPriority[t.priority] += 1;
  const aging = { "<1h": 0, "1-4h": 0, "4-24h": 0, "1-3d": 0, ">3d": 0 };
  for (const t of open) {
    const h = (now - Date.parse(t.createdAt)) / 3_600_000;
    aging[h < 1 ? "<1h" : h < 4 ? "1-4h" : h < 24 ? "4-24h" : h < 72 ? "1-3d" : ">3d"] += 1;
  }
  return {
    totals: {
      open: open.length,
      unassigned: open.filter((t) => !t.assigneeId).length,
      escalated: open.filter((t) => t.escalationCount > 0).length,
      slaRisk: open.filter((t) => { const d = sla(t); return d != null && d > 0 && d < 3_600_000; }).length,
      slaBreached: open.filter((t) => { const d = sla(t); return d != null && d <= 0; }).length,
      resolved: all.filter((t) => !t.open).length,
      pending: open.filter((t) => /pending/i.test(t.status)).length,
      customerWaiting: open.filter((t) => t.source !== "internal" && !t.assigneeId).length,
      managementEscalations: open.filter((t) => t.level && (rankOf.get(t.level) ?? 0) >= mgmtRank).length,
      mentionedAdmin: open.filter((t) => t.mentionedAdmin).length,
    },
    byLevel: levels.map((l) => ({ key: l.key, name: l.name, count: open.filter((t) => t.level === l.key).length })),
    byPriority, aging,
    byTeam: teams.map((tm) => ({ id: tm.id, name: clean(tm.payload.name), open: open.filter((t) => t.teamId === tm.id).length, agents: agents.filter((a) => a.teamIds.includes(tm.id)).length })),
    agents: agents.filter((a) => a.levelKey && a.active).map((a) => ({ id: a.id, name: a.name, designation: a.designation, level: a.levelKey, availability: a.availability, load: a.load, teamIds: a.teamIds, onDuty: a.onDuty })),
  };
}
