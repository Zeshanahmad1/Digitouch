/**
 * Public status page: what a customer may see. Pure code (no database).
 * Only nodes the Cloud Administrator marked "show on the status page" are listed, and only name, place and state:
 * never a host name, address, latency or error text.
 */
export type PublicNode = { name: string; place: string; status: "operational" | "degraded" | "outage" | "unknown" };
export type Overall = "operational" | "degraded" | "outage" | "unknown";
export const NOTICE_LEVELS = ["info", "warning", "outage"] as const;

export const publicStatusOf = (s: unknown): PublicNode["status"] => (s === "up" ? "operational" : s === "degraded" ? "degraded" : s === "down" ? "outage" : "unknown");

export function overallStatus(nodes: PublicNode[], noticeLevel?: string): Overall {
  const states = nodes.map((n) => n.status);
  if (noticeLevel === "outage" || states.includes("outage")) return "outage";
  if (noticeLevel === "warning" || states.includes("degraded")) return "degraded";
  if (!states.length) return noticeLevel === "info" ? "operational" : "unknown";
  return states.every((s) => s === "unknown") ? "unknown" : "operational";
}

export function validateNotice(body: Record<string, unknown>): { ok: true; value: { message: string; level: (typeof NOTICE_LEVELS)[number] } } | { ok: false; error: string } {
  const message = String(body.message ?? "").trim();
  const level = String(body.level ?? "info").toLowerCase();
  if (message.length < 5 || message.length > 600) return { ok: false, error: "Write the notice in 5 to 600 characters." };
  if (!(NOTICE_LEVELS as readonly string[]).includes(level)) return { ok: false, error: "Choose info, warning or outage." };
  return { ok: true, value: { message, level: level as (typeof NOTICE_LEVELS)[number] } };
}
