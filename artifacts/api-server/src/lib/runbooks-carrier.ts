/**
 * Carrier runbooks for an SMS / voice operations desk, plus the text matcher used by the War Room.
 * Standard NOC steps only: no company names, prices, numbers or promises. "Escalate to" lines say "L2 or the
 * manager on duty": change them to your own team when you edit a runbook. Pure code (no database).
 */
import type { Runbook } from "./runbooks";

const rb = (title: string, keywords: string, steps: string[], notes = "Carrier starter checklist: adjust to your own platform and escalation rules."): Runbook =>
  ({ title, keywords: keywords.split(",").map((k) => k.trim().toLowerCase()), sources: [], steps, notes });

export const CARRIER_RUNBOOKS: Runbook[] = [
  rb("SMPP bind down or vendor connection lost", "smpp,bind,unbind,vendor down,connection lost,session down,enquire_link", [
    "Read which vendor or connection lost the bind and since when (UTC).",
    "Check Planned work and the Change log: was anything changed for this vendor or your IP address?",
    "Look at the last bind response or disconnect reason in the platform log (bad credentials, IP not allowed, max sessions, network).",
    "Test reachability of the vendor host and port from the platform server.",
    "Do not restart the connection in a tight loop: one reconnect, then wait and look at the reason.",
    "Check whether traffic automatically moved to another route and whether that route has enough capacity.",
    "Contact the vendor NOC with the time in UTC, your source IP and the disconnect reason. Note the contact time in the ticket.",
    "Not restored in 15 minutes: escalate to L2 or the manager on duty and tell the account owners of affected customers." ]),
  rb("Delivery rate (DLR) dropped on a route", "delivery rate,dlr rate,low dlr,delivery drop,undeliv,dlr drop,success rate", [
    "Read the route, the destination operator and the delivery rate now compared with its normal level.",
    "Open the traffic view: is it one customer, one destination operator or the whole route?",
    "Look at the failure statuses (UNDELIV, EXPIRED, REJECTD): a rise in REJECTD often means a content or sender block, EXPIRED means delays.",
    "Check Planned work and the Change log for the vendor and the route.",
    "Send 3 or 4 test messages to numbers you control on the affected operator and note the result.",
    "If the route is clearly degraded, ask a manager to move traffic to the next best route (use a Route action so it is approved and logged).",
    "Open a ticket with the vendor with message IDs, the time in UTC and the failure statuses.",
    "Record the drop and the fix in the incident timeline and, if customers noticed, tell the account owners." ]),
  rb("Delivery reports (DLR) missing or very late", "no dlr,missing dlr,dlr delay,dlr missing,pending,no delivery report", [
    "Check whether messages are accepted by the vendor (submit OK) but stay without a final status.",
    "Find out whether it is one vendor, one operator or everything.",
    "Check that the DLR return path is working (the vendor connection is bound for receiving, no queue stuck on your side).",
    "Compare with the normal DLR delay of this operator: some operators are always slow.",
    "Ask the vendor whether they have a DLR delay or a known issue.",
    "Tell affected customers that messages may be delivered even when the report is late. Do not resend in bulk." ]),
  rb("SMS latency spike", "latency,slow delivery,delay spike,high latency,delayed", [
    "Read the route and the latency now compared with normal.",
    "Check the sending queue and the sending speed: are messages waiting on your side or on the vendor side?",
    "Check the vendor connection (window size, throttling, errors) and CPU and memory of the platform server.",
    "If one route is slow and another is healthy, ask a manager to move time-critical traffic (OTP) first.",
    "Open a ticket with the vendor with 3 or 4 message IDs and the submit and delivery times in UTC.",
    "Update the incident every 15 minutes until latency is back to normal." ]),
  rb("Queue growing or sending speed (TPS) limit reached", "queue,tps,throttl,backlog,rate limit,too many requests,window full", [
    "Read the queue size and which customer, route or vendor it belongs to.",
    "Check whether the vendor is slowing you down (throttle errors, full window) or your own platform is slow.",
    "Check whether a customer started a large campaign without notice: ask the account owner.",
    "Do not delete queued messages. Time-critical messages must be sent first: ask a manager to prioritise OTP traffic.",
    "If the vendor limit is too low, contact the vendor with the expected volume and ask for a higher limit.",
    "When the queue is empty, write the cause and the fix in the ticket." ]),
  rb("Voice route failing: ASR or call duration dropped", "asr,acd,call failures,voice route,sip 503,sip 408,no circuit,call completion", [
    "Read the route and destination and the ASR (answer rate) and ACD (average call length) compared with normal.",
    "Check the SIP error codes of failed calls: 503 and 408 point to the route, 403 to credentials or IP, 404 to bad numbers.",
    "Check Planned work and the Change log for the vendor and the trunk.",
    "Place a few test calls to the destination on this route and on an alternative route.",
    "If the route is degraded, ask a manager to move traffic to a better route using a Route action.",
    "Open a ticket with the vendor: time in UTC, called numbers, SIP codes and sample call IDs." ]),
  rb("Voice quality: one-way audio, jitter or packet loss", "one-way,no audio,jitter,packet loss,rtp,choppy,echo,call quality", [
    "Find out whether it affects one customer, one route or everything.",
    "One-way audio is usually a media (RTP) or NAT problem: check the customer's firewall and the media addresses in the SIP messages.",
    "For jitter or packet loss, check the link between you and the vendor and between you and the customer.",
    "Check that both sides use the same codec and that no transcoding server is overloaded.",
    "Capture one failing call (SIP and RTP) with its time in UTC for the vendor or the customer.",
    "Ask a manager to move traffic to another route if the quality problem is on the vendor side." ]),
  rb("Suspected fraud or traffic pumping", "fraud,pumping,irsf,premium,unusual destination,toll fraud,sudden spike,abuse", [
    "Read the account, the destinations and the volume now compared with the normal level of this account.",
    "Check whether the customer announced a campaign: ask the account owner.",
    "Look for unusual destinations (premium or very small countries), a sudden rise at night, or many one-time-password requests from one source.",
    "If it looks like fraud, tell the manager on duty at once and ask for the account or the route to be limited (use a Route action so it is approved and logged).",
    "Keep the evidence: account, destinations, volume, times in UTC and sample message or call IDs.",
    "Tell the customer's account owner, never by writing the password or key in a message. After it is resolved, record the cause and what changed." ]),
  rb("Vendor invoice or traffic mismatch", "mismatch,reconcil,dispute,billing difference,invoice difference,vendor invoice", [
    "Read the vendor, the period and the difference (amount and number of messages or minutes).",
    "Compare the vendor statement with your own traffic for the same period in UTC. Check the time zone first.",
    "Look at the difference by destination and by rate: a different rate is the most common cause.",
    "Check failed or rejected messages that the vendor charged, and duplicates caused by retries.",
    "Prepare a short list of sample message or call IDs for the vendor.",
    "Send the dispute to the vendor in writing and note the date in the ticket. Do not delay payment of the undisputed part." ]),
  rb("Customer reports messages not delivered (ticket check)", "not delivered,customer complaint,messages failing,undelivered,sms not received", [
    "Get from the customer: three or four message IDs, destination numbers or operator, sender ID and the time in UTC.",
    "Look up the delivery status of those messages in the platform.",
    "Check whether the problem is only this customer or also others on the same route and operator.",
    "Check number format and sender ID rules for that country: they are the most common cause.",
    "If the route is the cause, follow the \"Delivery rate (DLR) dropped on a route\" runbook.",
    "Reply to the customer with what you found and the next step. Keep the ticket reference in every message." ]),
];

export type RunbookLike = { id?: number; title: string; keywords: string[]; steps: string[]; notes?: string };

/** Runbooks whose keywords appear in the given text (room title, summary, linked alarm text). Best match first. */
export function matchByText<T extends RunbookLike>(runbooks: T[], text: string, limit = 3): T[] {
  const t = String(text ?? "").toLowerCase();
  if (!t.trim()) return [];
  return runbooks
    .map((r) => ({ r, score: r.keywords.filter((k) => k && t.includes(k)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.r.title.localeCompare(b.r.title))
    .slice(0, limit)
    .map((x) => x.r);
}

/** The step marker written into the incident timeline when somebody ticks a step. */
export const stepMarker = (title: string, n: number, step: string) => `Runbook step done: “${title}” · step ${n}: ${step}`.slice(0, 1000);
const MARK = /^Runbook step done: “(.+)” · step (\d+): /;
/** Which steps of which runbooks are already ticked, from the timeline texts. Keys are `${title}#${n}`. */
export function doneSteps(texts: string[]): Set<string> {
  const out = new Set<string>();
  for (const t of texts) { const m = MARK.exec(t); if (m) out.add(`${m[1]}#${Number(m[2])}`); }
  return out;
}
