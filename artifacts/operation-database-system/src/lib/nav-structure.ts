/**
 * One sidebar structure for everyone. What a role may OPEN is unchanged (App.tsx still decides that, page by page);
 * this file only decides which group a page sits in and in what order, so the same page is always in the same place.
 */
export type NavGroupDef = { id: string; label: string; hint: string; items: string[] };

export const NAV_GROUPS: NavGroupDef[] = [
  { id: "home", label: "Home", hint: "Your day, tasks and notices", items: ["/", "/workspace", "/tasks", "/notices", "/app-requests", "/share-with-ceo"] },
  { id: "telecom", label: "Telecom (Alaris)", hint: "Alaris Labs, traffic, money, billing and routing", items: ["/alaris", "/traffic-money", "/billing-routing"] },
  { id: "support", label: "Customer & Support", hint: "Tickets, complaints, live chat, customers", items: ["/tickets", "/complaints", "/live-support", "/customer-mail", "/escalations", "/support-hub", "/customers", "/organizations"] },
  { id: "noc", label: "NOC & Monitoring", hint: "Operations, alarms, incidents and changes", items: ["/noc-operations", "/handover", "/alarms", "/monitoring", "/live-sources", "/war-room", "/change-management", "/network-guard", "/noc-playbook"] },
  { id: "insights", label: "Insights & Reports", hint: "Numbers, trends and executive views", items: ["/insights", "/ops-insights", "/executive", "/executive-insights", "/ceo-desk"] },
  { id: "communication", label: "Communication", hint: "Chat, meetings, Teams, Slack, translator", items: ["/chat", "/meetings", "/teams", "/team-connect", "/translator"] },
  { id: "people", label: "People & Finance", hint: "HR, finance and performance", items: ["/hr", "/finance", "/performance", "/direction-center"] },
  { id: "admin", label: "Admin & Tools", hint: "Setup, integrations, databases, access", items: ["/operations-center", "/advanced-tools", "/connections-admin", "/noc-setup", "/team", "/databases", "/duplicates", "/cloud-administrator", "/platform-owner"] },
  { id: "me", label: "Me", hint: "Profile, settings, leave, pay, email and personal tools", items: ["/profile", "/settings", "/leave", "/my-pay", "/my-calendar", "/my-interviews", "/my-connections", "/email-settings", "/dt-generator", "/training", "/utility-center"] },
];

const HOME_OF = new Map<string, string>();
for (const g of NAV_GROUPS) for (const h of g.items) HOME_OF.set(h, g.id);

/** The group a page belongs to ("me" for anything not listed, so a new page is never lost). */
export const groupOf = (href: string): string => HOME_OF.get(href) ?? "me";

/** Position of a page inside its group (unlisted pages go last). */
export const orderOf = (href: string): number => {
  const g = NAV_GROUPS.find((x) => x.id === groupOf(href));
  const i = g ? g.items.indexOf(href) : -1;
  return i < 0 ? 999 : i;
};

/** Takes every page a role is allowed to have (in any order) and returns the groups, empty ones left out. */
export function regroup(hrefs: string[]): NavGroupDef[] {
  const wanted = new Set(hrefs);
  return NAV_GROUPS
    .map((g) => ({ ...g, items: [...g.items.filter((h) => wanted.has(h)), ...[...wanted].filter((h) => groupOf(h) === g.id && !g.items.includes(h))] }))
    .filter((g) => g.items.length > 0);
}

/** Pinned pages: add or remove one, keeping at most 8. */
export function togglePin(pins: string[], href: string): string[] {
  return pins.includes(href) ? pins.filter((p) => p !== href) : [...pins, href].slice(-8);
}

/** Extra search words (old names, common wording) so "monitoring" or "email" still finds the right page. */
export const NAV_ALIASES: Record<string, string> = {
  "/alaris": "alaris labs switch sms voice telecom",
  "/traffic-money": "traffic money cdr billing revenue margin",
  "/billing-routing": "billing routing rates vendors",
  "/monitoring": "monitoring health status",
  "/live-sources": "live monitoring sources",
  "/alarms": "alarms alerts monitoring",
  "/ops-insights": "ops insights monitoring analytics",
  "/customer-mail": "email mail inbox customer",
  "/email-settings": "email mail settings mailbox",
  "/my-calendar": "calendar inbox email",
  "/operations-center": "cloud operations devices integrations",
  "/advanced-tools": "integrations tools connectors",
  "/utility-center": "utility tools calculators",
  "/dt-generator": "dt ticket id generator",
  "/leave": "leave holiday vacation off",
  "/my-pay": "pay salary payslip appraisal",
  "/team": "personnel roles members staff",
  "/translator": "translate translation language",
};
export const matchesNav = (label: string, href: string, query: string): boolean => {
  const q = query.trim().toLowerCase();
  return !q || label.toLowerCase().includes(q) || (NAV_ALIASES[href] ?? "").includes(q);
};
