/** How an escalation's delivery is shown: colour, label and the per-channel lines. Pure, so it is tested. */
export type DeliveryInfo = {
  overall?: string;
  inApp?: { ok: boolean; error?: string };
  email?: { status: "sent" | "skipped" | "failed"; message?: string };
  attempts?: number;
};
export type DeliveryView = { tone: "green" | "amber" | "red" | "grey"; label: string; icon: "check" | "alert" | "x" | "clock"; channels: Array<{ name: string; ok: boolean | null; text: string }>; errors: string[]; canRetry: boolean };

export function deliveryView(d: DeliveryInfo | undefined | null): DeliveryView {
  if (!d || !d.overall || d.overall === "pending") {
    return { tone: "grey", label: "Sending", icon: "clock", channels: [], errors: [], canRetry: false };
  }
  const channels: DeliveryView["channels"] = [];
  const errors: string[] = [];
  if (d.inApp) {
    channels.push({ name: "In-app alert", ok: d.inApp.ok, text: d.inApp.ok ? "saved" : "not saved" });
    if (!d.inApp.ok && d.inApp.error) errors.push(`In-app: ${d.inApp.error}`);
  }
  if (d.email) {
    const ok = d.email.status === "sent" ? true : d.email.status === "failed" ? false : null;
    channels.push({ name: "E-mail", ok, text: d.email.status === "sent" ? "sent" : d.email.status === "skipped" ? "skipped" : "failed" });
    if (d.email.status === "failed" && d.email.message) errors.push(`E-mail: ${d.email.message}`);
  }
  if (d.overall === "delivered") return { tone: "green", label: "Delivered", icon: "check", channels, errors, canRetry: false };
  if (d.overall === "partial") return { tone: "amber", label: "Partly delivered", icon: "alert", channels, errors, canRetry: true };
  return { tone: "red", label: "Not delivered", icon: "x", channels, errors, canRetry: true };
}

/** "Open" until the receiver confirms. */
export const statusText = (r: { status?: string; ackBy?: string }) => (r.status === "acknowledged" ? `Acknowledged${r.ackBy ? ` by ${r.ackBy}` : ""}` : "Awaiting acknowledgement");

/** Case-insensitive filter over the visible columns. */
export function matchesFilter(r: Record<string, unknown>, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  return [r.ticketRef, r.subject, r.fromName, r.toName, r.hop, r.reason, r.requesterName, r.company].some((v) => String(v ?? "").toLowerCase().includes(needle));
}
