/**
 * One sidebar structure for everyone. What a role may OPEN is unchanged (App.tsx still decides that, page by page);
 * this file only decides which group a page sits in and in what order, so the same page is always in the same place.
 */
export type NavGroupDef = { id: string; label: string; hint: string; items: string[] };

export const NAV_GROUPS: NavGroupDef[] = [
  { id: "alaris", label: "Alaris Telecom", hint: "Alaris hub, live traffic billing, rate sheets & routing, Messaging Assurance, Network Guard", items: ["/alaris", "/traffic-money", "/billing-routing", "/messaging-assurance", "/network-guard"] },
  { id: "noc", label: "NOC", hint: "Operations, handover, alarms, monitoring, incidents, changes, playbook, setup", items: ["/noc-operations", "/handover", "/alarms", "/monitoring", "/live-sources", "/war-room", "/change-management", "/noc-playbook", "/ops-insights", "/noc-setup"] },
  { id: "support", label: "Support & Communication", hint: "Tickets, complaints, live support, customers, escalations, mail, chat, meetings, teams, translator", items: ["/tickets", "/complaints", "/live-support", "/customer-mail", "/escalations", "/support-hub", "/customers", "/organizations", "/notices", "/chat", "/meetings", "/teams", "/team-connect", "/translator", "/web-search"] },
  { id: "management", label: "Management", hint: "Insights, executive, CEO desk, HR, finance, performance", items: ["/", "/insights", "/executive", "/executive-insights", "/ceo-desk", "/hr", "/finance", "/performance", "/direction-center"] },
  { id: "cloud-admin", label: "Cloud Administration", hint: "Server & Tenant Manager, Firewall & Security Center, App Directory, Cloud Control", items: ["/server-tenant-manager", "/firewall-security-center", "/apps", "/infrastructure", "/cloud-administrator", "/platform-owner", "/org-settings"] },
  { id: "admin", label: "Platform / Admin", hint: "Integrations, team, databases, tools", items: ["/advanced-tools", "/connections-admin", "/operations-center", "/team", "/databases", "/duplicates", "/app-requests"] },
  { id: "me", label: "Me", hint: "Profile, settings, leave, pay, calendar and personal tools", items: ["/workspace", "/tasks", "/profile", "/settings", "/leave", "/my-pay", "/my-calendar", "/my-interviews", "/my-connections", "/share-with-ceo", "/training", "/utility-center"] },
];

/**
 * Pages that stay reachable by their old address but are NOT shown in the sidebar, quick-jump or pinned list for anyone:
 * Email settings and the DT Generator already live inside Ticket Management (Support center tabs), so a second copy under "Me" would only confuse.
 */
export const HIDDEN_PAGES: string[] = ["/email-settings", "/dt-generator"];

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
  const wanted = new Set(hrefs.filter((h) => !HIDDEN_PAGES.includes(h)));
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
  "/web-search": "search google web internet lookup answer perplexity ask",
  "/org-settings": "organization settings company branding profile ticketing generators white-label tenant",
  "/infrastructure": "infrastructure servers firewall deploy container host agent cloudflare tenant",
  "/server-tenant-manager": "server tenant manager routing multi-tenant dynamic link node health uptime latency limits",
  "/firewall-security-center": "firewall security center waf lockdown threat monitor ip ban sqli xss ddos attack probe",
};
export const matchesNav = (label: string, href: string, query: string): boolean => {
  const q = query.trim().toLowerCase();
  return !q || label.toLowerCase().includes(q) || (NAV_ALIASES[href] ?? "").includes(q);
};
