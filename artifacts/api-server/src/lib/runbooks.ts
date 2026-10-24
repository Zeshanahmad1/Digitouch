/**
 * Runbooks: short step-by-step checklists shown next to a matching alarm. Pure code (no database).
 * A runbook matches an alarm when the alarm's host or summary contains one of its keywords.
 */
export type Runbook = { title: string; keywords: string[]; sources: string[]; steps: string[]; notes: string };
const clean = (v: unknown) => String(v ?? "").trim();
const list = (v: unknown, sep: RegExp) => (Array.isArray(v) ? v : clean(v).split(sep)).map((x) => clean(x)).filter(Boolean);

export function validateRunbook(body: Record<string, unknown>, existing?: Partial<Runbook>): { ok: true; value: Runbook } | { ok: false; error: string } {
  const pick = (k: keyof Runbook, fb: unknown) => (body[k] === undefined ? (existing?.[k] ?? fb) : body[k]);
  const title = clean(pick("title", ""));
  if (title.length < 3 || title.length > 120) return { ok: false, error: "Title must be 3 to 120 characters." };
  const keywords = [...new Set(list(pick("keywords", []), /[,\n]/).map((k) => k.toLowerCase()))];
  if (!keywords.length || keywords.length > 15 || keywords.some((k) => k.length < 2 || k.length > 40)) return { ok: false, error: "Add 1 to 15 keywords (2 to 40 characters each), for example: bgp, peer down." };
  const sources = [...new Set(list(pick("sources", []), /[,\n]/).map((s) => s.toLowerCase()))].slice(0, 10);
  const steps = list(pick("steps", []), /\n/);
  if (!steps.length || steps.length > 25 || steps.some((s) => s.length > 400)) return { ok: false, error: "Add 1 to 25 steps (up to 400 characters each), one per line." };
  const notes = clean(pick("notes", ""));
  if (notes.length > 1000) return { ok: false, error: "Notes must be 1000 characters or fewer." };
  return { ok: true, value: { title, keywords, sources, steps, notes } };
}

/** Runbooks that fit this alarm, best match (most keywords found) first. */
export function matchRunbooks<T extends Runbook>(runbooks: T[], a: { source?: unknown; host?: unknown; summary?: unknown }): T[] {
  const text = `${clean(a.host)} ${clean(a.summary)}`.toLowerCase();
  const source = clean(a.source).toLowerCase();
  return runbooks
    .map((r) => ({ r, score: r.keywords.filter((k) => text.includes(k)).length }))
    .filter((x) => x.score > 0 && (!x.r.sources.length || x.r.sources.includes(source)))
    .sort((a1, b1) => b1.score - a1.score || a1.r.title.localeCompare(b1.r.title))
    .map((x) => x.r);
}

/** Generic starting points. Edit them to match your own devices and procedures. */
export const STARTER_RUNBOOKS: Runbook[] = [
  { title: "BGP session down", keywords: ["bgp", "peer down", "neighbor down", "adjchange"], sources: [], notes: "Starter checklist: adjust to your own routers and escalation rules.", steps: [
    "Read the alarm: which device and which neighbor (peer IP) went down, and since when.",
    "Open the Change log and Planned work: was anything changed or planned on this device or peer in the last 2 hours?",
    "On the device run: show ip bgp summary. Note the state (Idle, Active, Established) and the uptime of this neighbor.",
    "Run: show ip interface brief and show interfaces <interface>. Is the link up? Any input errors or CRC counts rising?",
    "Run: ping <peer IP> and traceroute <peer IP>. Is the peer reachable?",
    "Run: show logging. Look for the notification reason (hold timer expired, cease, no route).",
    "If your side looks healthy, contact the peer's NOC with the times and the notification text.",
    "Not restored in 15 minutes: escalate to L2 from the ticket and write what you checked in the ticket notes." ] },
  { title: "Interface flapping or link down", keywords: ["flap", "updown", "link down", "interface down", "changed state"], sources: [], notes: "Starter checklist.", steps: [
    "Read which interface and device. Several alarms for the same site usually mean one cause (power, fiber, upstream).",
    "Check the Change log and Planned work for this device.",
    "Run: show interfaces <interface>. Check errors, CRC, resets and the last flap time.",
    "Run: show logging and look at the order of up/down events and any optic warnings.",
    "A flapping optic or cable is the most common cause: ask on-site staff to reseat or replace the cable / optic.",
    "If the interface carries customer traffic, tell the account owner and note the impact in the ticket." ] },
  { title: "High temperature, fan or power fault", keywords: ["temp", "thermal", "fan", "power", "envmon", "enviromon", "overheat"], sources: [], notes: "Starter checklist.", steps: [
    "Read the device and the reading (temperature value, which fan or power supply).",
    "Call or message on-site staff: check room cooling, blocked airflow and rack doors.",
    "If a second power supply is present, confirm it is carrying the load before anything is touched.",
    "Critical temperature or a shutdown warning: escalate to the manager on duty immediately.",
    "Open a hardware replacement request if a fan or power supply has failed; note the serial number in the ticket." ] },
  { title: "SMS traffic spike (possible spamming)", keywords: ["spike", "spam", "sms/min", "surge", "traffic"], sources: ["route-guard"], notes: "Starter checklist.", steps: [
    "Open Network Guard, Routes tab: compare the current SMS per minute with the normal level of that route.",
    "Ask the account manager whether the customer announced a campaign.",
    "If not announced: find the sending account or sender ID in your platform and look at the content pattern.",
    "Ask the Cloud Administrator to confirm isolation of the route (it is isolated automatically only for very large surges).",
    "Record the sender, volume and time in the ticket. After it is resolved, release the route in Network Guard." ] },
  { title: "Route prefix or origin changed (possible BGP leak)", keywords: ["prefix", "hijack", "leak", "origin"], sources: ["route-guard"], notes: "Starter checklist.", steps: [
    "Read the expected and the seen prefix / origin AS in the alarm.",
    "Check the Change log and Planned work: was a renumbering or new announcement planned?",
    "If it was NOT planned: treat it as a security incident, tell the manager on duty and the Cloud Administrator now.",
    "Ask the upstream provider to confirm what they announce for this route.",
    "If the new values are correct, release the route in Network Guard with 'the new prefix / origin is correct'." ] },
  { title: "Gateway node offline", keywords: ["gateway node", "is offline", "no heartbeat"], sources: ["gateway-health"], notes: "Starter checklist.", steps: [
    "Open Network Guard and select the node: read the last error and the status history.",
    "Press Check now once to rule out a single lost check.",
    "Check Planned work and the Change log for the node's site.",
    "Check the node's other alarms and syslog findings in the same panel (power, link, hardware).",
    "Contact the data-centre or hosting provider if the whole site is unreachable.",
    "Update the ticket every 15 minutes until the node is back online." ] },
  { title: "Memory, CPU, card or restart problem", keywords: ["memory", "cpu", "malloc", "restart", "card", "parity", "reload"], sources: [], notes: "Starter checklist.", steps: [
    "Read the device and the message (memory allocation failure, CPU hog, card error, restart).",
    "Run: show version (uptime and last reload reason) and show logging.",
    "A restart you did not plan: check the power and temperature alarms for the same device first.",
    "A repeating card or parity error is a hardware warning: open a replacement request before it fails completely.",
    "Escalate to L2 with the log lines attached." ] },
];
