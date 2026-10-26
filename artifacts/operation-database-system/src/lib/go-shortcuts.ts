/**
 * "Go to" keyboard shortcuts for the sidebar: press G, then one letter, and the app jumps to that page
 * (like Gmail / GitHub). Only pages the signed-in person may open are ever offered. Pure logic, so it is unit-tested.
 */
export type GoKey = { key: string; href: string; label: string };

export const GO_KEYS: GoKey[] = [
  { key: "d", href: "/", label: "Live dashboard" },
  { key: "x", href: "/executive", label: "Executive dashboard" },
  { key: "t", href: "/tickets", label: "Ticket Management" },
  { key: "c", href: "/complaints", label: "Customer Complaints" },
  { key: "e", href: "/escalations", label: "Escalations" },
  { key: "s", href: "/support-hub", label: "Support Hub" },
  { key: "o", href: "/noc-operations", label: "NOC Operations" },
  { key: "v", href: "/live-sources", label: "Live Monitoring" },
  { key: "z", href: "/network-guard", label: "Network Guard" },
  { key: "p", href: "/noc-playbook", label: "NOC Playbook" },
  { key: "i", href: "/ops-insights", label: "Ops Insights" },
  { key: "b", href: "/billing-routing", label: "Billing & Routing" },
  { key: "u", href: "/customers", label: "Customers" },
  { key: "h", href: "/chat", label: "Team chat" },
  { key: "n", href: "/notices", label: "Notice board" },
  { key: "m", href: "/meetings", label: "Meetings" },
  { key: "r", href: "/translator", label: "Translator" },
  { key: "w", href: "/workspace", label: "My Workspace" },
  { key: "k", href: "/tasks", label: "Tasks" },
  { key: "l", href: "/training", label: "Training Library" },
  { key: "a", href: "/app-requests", label: "App Requests" },
  { key: "f", href: "/profile", label: "My Profile" },
  { key: "y", href: "/settings", label: "Settings" },
];

export const GO_WINDOW_MS = 1500;

/** Pages this person may open, in shortcut order. */
export const availableGoKeys = (allowedHrefs: string[]): GoKey[] => {
  const ok = new Set(allowedHrefs);
  return GO_KEYS.filter((g) => ok.has(g.href));
};

export const goTitle = (href: string, label: string): string => {
  const g = GO_KEYS.find((x) => x.href === href);
  return g ? `${label} (shortcut: G then ${g.key.toUpperCase()})` : label;
};

export type KeyInput = { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; typing?: boolean };
export type GoResult = { handled: boolean; armed: boolean; go?: string };

/** Small state machine: "g" arms it for a moment, the next letter picks the page. */
export function createGoNav(now: () => number = Date.now) {
  let armedAt = 0;
  return {
    isArmed: () => armedAt > 0 && now() - armedAt < GO_WINDOW_MS,
    disarm: () => { armedAt = 0; },
    press(e: KeyInput, allowedHrefs: string[]): GoResult {
      if (e.typing || e.ctrlKey || e.metaKey || e.altKey) { armedAt = 0; return { handled: false, armed: false }; }
      const k = String(e.key ?? "").toLowerCase();
      const armed = armedAt > 0 && now() - armedAt < GO_WINDOW_MS;
      if (!armed) {
        if (k === "g") { armedAt = now(); return { handled: true, armed: true }; }
        return { handled: false, armed: false };
      }
      if (k === "shift" || k === "g") { if (k === "g") armedAt = now(); return { handled: true, armed: k === "g" }; }
      armedAt = 0;
      if (k === "escape") return { handled: true, armed: false };
      const target = availableGoKeys(allowedHrefs).find((g) => g.key === k);
      return target ? { handled: true, armed: false, go: target.href } : { handled: false, armed: false };
    },
  };
}
