/**
 * Extra search groups for the global search (Ctrl+K): alarms, incidents, changes, runbooks and knowledge-base articles.
 * Pure: the route loads the rows, this decides who may see what and what matches. Same rules as each module's own page.
 */
import { matchText, snippet } from "./search-match";

export type Rec = { id: number; payload: Record<string, unknown>; createdAt?: Date | string };
export type Item = { id: number; title: string; subtitle: string; href: string };
export type Group = { kind: string; label: string; items: Item[] };
export type MoreInput = { alarms: Rec[]; rooms: Rec[]; changes: Rec[]; runbooks: Rec[]; articles: Rec[] };

const s = (v: unknown) => String(v ?? "").trim();
const DESK_ROLES = ["member", "admin", "super_admin", "director", "ceo", "superadmin"];
const MGMT_ROLES = ["admin", "super_admin", "director", "ceo", "superadmin"];
const LIMIT = 5;

/** Who may see which group. Read-only accounts, finance and HR see none of the NOC groups. */
export const canSeeNoc = (role: string, hasLevel = false) => DESK_ROLES.includes(role) || (hasLevel && role !== "read_only_member");
export const isStaffRole = (role: string) => MGMT_ROLES.includes(role);

export function searchMoreGroups(q: string, role: string, hasLevel: boolean, d: MoreInput): Group[] {
  const out: Group[] = [];
  const add = (kind: string, label: string, items: Item[]) => { if (items.length) out.push({ kind, label, items: items.slice(0, LIMIT) }); };
  if (!s(q)) return out;
  const noc = canSeeNoc(role, hasLevel);

  if (noc) {
    add("alarm", "Alarms", d.alarms
      .filter((a) => a.payload.suppressed !== true && matchText(q, a.payload.host, a.payload.summary, a.payload.title, a.payload.source, a.payload.severity))
      .sort((a, b) => b.id - a.id)
      .map((a) => ({ id: a.id, title: s(a.payload.summary) || s(a.payload.title) || s(a.payload.host) || `Alarm #${a.id}`, subtitle: `${s(a.payload.severity) || "P4"} · ${s(a.payload.host)} · ${s(a.payload.status) || "firing"}`, href: "/alarms" })));
    add("incident", "Incidents", d.rooms
      .filter((r) => matchText(q, r.payload.title, r.payload.summary, r.payload.severity))
      .sort((a, b) => b.id - a.id)
      .map((r) => ({ id: r.id, title: s(r.payload.title) || `Incident #${r.id}`, subtitle: s(r.payload.severity), href: "/war-room" })));
    add("change", "Changes", d.changes
      .filter((c) => matchText(q, c.payload.title, c.payload.description, (c.payload.targets as unknown[] | undefined)?.join?.(" ")))
      .sort((a, b) => b.id - a.id)
      .map((c) => ({ id: c.id, title: s(c.payload.title) || `Change #${c.id}`, subtitle: s(c.payload.type) || s(c.payload.impact), href: "/change-management" })));
    add("runbook", "Runbooks", d.runbooks
      .filter((r) => matchText(q, r.payload.title, (r.payload.keywords as unknown[] | undefined)?.join?.(" "), (r.payload.steps as unknown[] | undefined)?.join?.(" ")))
      .map((r) => ({ id: r.id, title: s(r.payload.title) || "Runbook", subtitle: snippet((r.payload.steps as unknown[] | undefined)?.[0], q, 80), href: "/noc-playbook" })));
  }

  // Knowledge base: staff see drafts too; other desk users see published articles only.
  if (noc && role !== "read_only_member") {
    const staff = isStaffRole(role);
    add("article", "Knowledge base", d.articles
      .filter((a) => (staff || a.payload.published === true) && matchText(q, a.payload.title, a.payload.category, a.payload.body, (a.payload.keywords as unknown[] | undefined)?.join?.(" ")))
      .map((a) => ({ id: a.id, title: s(a.payload.title) || "Article", subtitle: `${s(a.payload.category)}${a.payload.published === true ? "" : " · draft"}`.replace(/^ · /, ""), href: "/support-hub" })));
  }
  return out;
}
