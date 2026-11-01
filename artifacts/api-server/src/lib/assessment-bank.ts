/**
 * Built-in assessment library. Every question here is ORIGINAL (written for Digi-Touch); nothing is copied from another organisation's test.
 * The topic lists were taken from what employers publish in their own job requirements (TCP/IP, BGP/OSPF, DNS, SNMP/syslog, VoIP/SS7,
 * incident handling, SLA maths, finance controls, structured interviewing, ...). Level: hard, with a strict server-side timer.
 *
 * Answer keys live only on the server. The candidate's browser receives the questions without them (see assessments.ts: prepare()).
 */
export type QKind = "single" | "multi" | "text";
export type Question = { id: string; topic: string; kind: QKind; text: string; options: string[]; answer: number[]; marks: number };
export type Assessment = { key: string; title: string; track: string; durationMin: number; passPct: number; instructions: string; questions: Question[] };

let n = 0;
const next = (p: string) => `${p}-${String(++n).padStart(2, "0")}`;
/** single-answer multiple choice: `correct` is the index of the right option */
const S = (p: string, topic: string, text: string, options: string[], correct: number, marks = 2): Question => ({ id: next(p), topic, kind: "single", text, options, answer: [correct], marks });
/** multi-select: every right option and no wrong one is needed for the marks (all or nothing) */
const M = (p: string, topic: string, text: string, options: string[], correct: number[], marks = 3): Question => ({ id: next(p), topic, kind: "multi", text, options, answer: [...correct].sort(), marks });
/** written answer: marked by a person (HR), never by the system */
const T = (p: string, topic: string, text: string, marks = 6): Question => ({ id: next(p), topic, kind: "text", text, options: [], answer: [], marks });

const RULES = "One attempt only. The timer runs on the server and does not stop if you close the page. Answers are saved while you work; when time ends the test is submitted automatically with what you saved. Do not leave this tab: every time you do is recorded for HR. Calculators and notes on paper are fine; asking another person or using AI tools is not allowed.";

/* ------------------------------------------------------------------ NOC ------------------------------------------------------------------ */
n = 0;
const NOC: Question[] = [
  S("noc", "Subnetting", "Interface 10.20.31.77/22. How many usable host addresses does this subnet have, and what is its broadcast address?", ["1022 hosts; broadcast 10.20.31.255", "1024 hosts; broadcast 10.20.31.255", "1022 hosts; broadcast 10.20.30.255", "510 hosts; broadcast 10.20.31.255"], 0),
  S("noc", "TCP", "TCP handshakes succeed and small requests work, but large responses stall. A firewall on the path drops all ICMP. Which cause fits best?", ["Path MTU discovery black hole (ICMP \"fragmentation needed\" is blocked)", "SYN flood protection on the server", "DNS cache poisoning", "Asymmetric NAT table timeout"], 0),
  S("noc", "BGP", "Two eBGP routes to the same prefix have equal weight. Which attribute is compared BEFORE AS-path length?", ["Lowest MED", "Highest LOCAL_PREF", "Lowest router-ID", "Oldest route"], 1),
  S("noc", "OSPF", "Two OSPF routers on one Ethernet segment stay in EXSTART/EXCHANGE and never reach FULL. What is the most common cause?", ["Interface MTU mismatch", "Different hello intervals", "Different area IDs", "Different router priorities"], 0),
  S("noc", "DNS", "You changed an A record (TTL 86400) two hours ago. Some users still reach the old IP. What is the correct explanation?", ["Root servers need 24 hours to propagate it", "Resolvers may cache the old answer until its TTL runs out", "The registrar locks changes for 24 hours", "Browsers ignore DNS for known sites"], 1),
  M("noc", "Monitoring", "Select ALL true statements.", ["SNMP traps are sent by the agent without being asked", "SNMPv2c encrypts the community string", "Syslog over UDP guarantees delivery", "SNMPv3 can provide both authentication and encryption"], [0, 3]),
  S("noc", "SMPP", "A submit_sm_resp returns ESME_RTHROTTLED. What is the correct client behaviour?", ["Resend the same message immediately", "Slow down, keep the message queued and retry after a delay", "Rebind with a new system_id", "Mark it permanently failed and refund the sender"], 1),
  S("noc", "SMPP", "A transceiver bind has a window of 10 and a 200 ms round trip. About how many submit_sm per second can it sustain at most?", ["10", "50", "200", "2"], 1),
  S("noc", "SMS DLR", "In an SMPP delivery receipt, stat:EXPIRED means:", ["The number is invalid", "The validity period ended before the message could be delivered", "The sender ID was rejected", "The handset replied with STOP"], 1),
  S("noc", "SMS encoding", "A message has 100 ASCII characters plus one Arabic character (UCS-2). How many segments are billed?", ["1", "2", "3", "4"], 1),
  S("noc", "SMS encoding", "A 320-character GSM-7 message with no extension characters is sent as a concatenated SMS. How many segments?", ["2", "3", "4", "1"], 1),
  S("noc", "Routing", "Messages routed by number range to operator A come back UNDELIV because many of those numbers moved to operator B. Best fix?", ["Raise the retry count", "Look up the current network (number portability / HLR) and route on that", "Switch the sender ID to numeric", "Send in smaller segments"], 1),
  S("noc", "VoIP", "SIP signalling works and calls connect, but one side hears nothing. Which cause is most likely?", ["RTP media not traversing NAT (no symmetric RTP or media relay)", "Wrong SIP user-agent string", "Registrar clock skew", "Too many Via headers"], 0),
  S("noc", "Alarm handling", "One core link fails and 300 alarms arrive in 5 minutes from downstream devices. Best practice?", ["Acknowledge them one by one in arrival order", "Correlate by topology, raise one root-cause incident and suppress the dependent alarms", "Raise the polling interval", "Disable alarms for that site permanently"], 1),
  S("noc", "Incident", "Severity 1: the primary SMS gateway is dropping 30% of a top client's traffic. What is the best order of the first actions?", ["Find root cause, then reroute, then tell the client", "Declare the incident and notify, reroute traffic to restore service, then keep a timeline while investigating", "Restart the gateway, then declare the incident", "Wait for the next monitoring cycle to confirm"], 1),
  S("noc", "Linux", "What does this command show: ss -tan state established '( sport = :2775 )' | wc -l ?", ["Listening sockets on port 2775", "Established TCP connections whose local port is 2775", "Packets dropped on port 2775", "Remote hosts that blocked port 2775"], 1),
  S("noc", "Linux", "Load average is 28 on an 8-core server while CPU is 80% idle. Most probable explanation?", ["Many processes are stuck in uninterruptible I/O wait (disk or network filesystem)", "The CPU is overheating", "The load average counter is broken", "Too many idle threads"], 0),
  S("noc", "Layer 1", "An interface shows rising CRC and input errors but no queue drops. Which layer should you check first?", ["Layer 7 application", "Layer 1 (cable, optics, port)", "Layer 4 firewall rules", "Layer 3 routing table"], 1),
  S("noc", "Switching", "Which switch becomes the spanning-tree root bridge by default?", ["The one with the highest MAC address", "The one with the lowest bridge ID (priority, then MAC)", "The oldest switch", "The one with the most ports"], 1),
  S("noc", "BGP", "A BGP neighbour is stuck in the Active state. What does it indicate?", ["Routes are being exchanged normally", "The TCP session to the peer (port 179) cannot be established", "The peer sent a NOTIFICATION about hold time", "The session is established with zero prefixes"], 1),
  S("noc", "Throughput", "Round-trip time is 120 ms and the TCP window is 64 KB without window scaling. Maximum throughput of one connection is about:", ["0.5 Mbps", "4.4 Mbps", "44 Mbps", "524 Mbps"], 1),
  S("noc", "SLA", "A 99.95% monthly availability target (30-day month). How much downtime is allowed?", ["4.3 minutes", "21.6 minutes", "43.2 minutes", "216 minutes"], 1),
  T("noc", "Troubleshooting", "Delivery rate to ONE operator dropped from 98% to 40%; all other routes are normal. Write the first six checks you would do, in order, and what each tells you (about 150 words)."),
  T("noc", "Communication", "Write the customer update for a 25-minute partial outage that is now resolved (maximum 80 words): what happened, impact, fix, next step.", 4),
];

/* ------------------------------------------------------------------ Operations ------------------------------------------------------------------ */
n = 0;
const OPS: Question[] = [
  S("ops", "Capacity", "12 tickets arrive per hour and each takes 20 minutes of work. How many agents are needed to keep occupancy at or below 85%?", ["4", "5", "6", "8"], 1),
  S("ops", "Statistics", "Average resolution time is 6 hours but the median is 2 hours. What does this indicate?", ["The data is symmetric", "A few very long tickets pull the average up (right-skewed), so report the median and percentiles", "The median is wrong", "Agents are working too fast"], 1),
  S("ops", "Backlog", "Backlog is 480. 150 tickets arrive and 120 are closed every day. What is the backlog after 8 days?", ["480", "600", "720", "960"], 2),
  S("ops", "SLA", "A P2 ticket has a 30-minute response SLA counted in business hours (09:00-18:00). It arrives at 17:40 on a weekday. When is the response due?", ["18:10 the same day", "09:10 the next business day", "09:30 the next business day", "10:00 the next business day"], 1),
  S("ops", "Change control", "At 17:55 on Friday someone asks for a high-risk production change with no rollback plan. Best answer?", ["Approve it, the team is available", "Defer it until a tested rollback plan and an approver are in place", "Do it but skip the approval", "Split it into three changes without a plan"], 1),
  S("ops", "KPIs", "First-contact resolution is 80%, handle time is falling fast and CSAT is dropping. What is the most likely cause?", ["Customers are happier with quick calls", "Agents are rushing or closing early; check the reopen rate and sample the tickets", "CSAT surveys are broken", "FCR is too high to be true"], 1),
  S("ops", "Queueing", "Utilisation stays at 92% and queues grow at peaks. What does queueing theory predict as utilisation approaches 100%?", ["Waiting time rises slowly and linearly", "Waiting time rises sharply, not linearly", "Waiting time stays constant", "Waiting time falls"], 1),
  S("ops", "Risk", "Which risk has the highest expected loss? A: 30% x 100,000  B: 5% x 1,000,000  C: 60% x 40,000  D: 90% x 10,000", ["A", "B", "C", "D"], 1),
  S("ops", "Vendors", "A vendor owes a 5% credit of the monthly fee for each full 0.1% below 99.9% availability. Availability was 99.6% and the fee is 20,000. What is the credit?", ["1,000", "2,000", "3,000", "4,000"], 2),
  S("ops", "Data", "Five clients: Client A has 10 times the volume of each other client and a 99% delivery rate; the other four have 95%. What is the volume-weighted rate?", ["95.8%", "97.0%", "97.9%", "98.6%"], 2),
  S("ops", "Bottleneck", "A process has three steps: 4 min (one worker), 6 min (two workers in parallel), 3 min (one worker). What is the maximum throughput?", ["10 per hour", "15 per hour", "20 per hour", "12.5 per hour"], 1),
  S("ops", "Governance", "In a RACI chart, how many people should be Accountable for one task?", ["Exactly one", "At least two", "As many as are Responsible", "None, only Responsible matters"], 0),
  S("ops", "Cost", "Outsourcing costs 2.10 per ticket. In-house costs 60,000 fixed plus 0.90 per ticket. At what monthly volume are the costs equal?", ["40,000", "50,000", "60,000", "75,000"], 1),
  S("ops", "Root cause", "Errors rose after Tuesday's release, but only for mobile clients on one app version. What is the best first investigation?", ["Restart all servers", "Break the errors down by app version, release time and endpoint, and check the rollback criteria", "Add more agents", "Wait one more week for a trend"], 1),
  M("ops", "Handover", "Which items must a shift handover contain? Select ALL that apply.", ["Open incidents with owner and next action", "Pending customer commitments with times", "Risks and planned changes for the next shift", "Personal opinions about colleagues"], [0, 1, 2]),
  T("ops", "Customer retention", "A major customer threatens to leave after three repeated incidents in one month. Write your action plan in order, with an owner and a time for each step (about 150 words)."),
  T("ops", "Reporting", "Design a daily operations report: list the six metrics you would show, and for each one say which decision it supports.", 5),
];

/* ------------------------------------------------------------------ Customer support ------------------------------------------------------------------ */
n = 0;
const SUP: Question[] = [
  S("sup", "De-escalation", "A customer writes in capitals that the service has failed twice this week. Best first reply?", ["Point out that capitals are rude", "Acknowledge the impact, apologise for it, state exactly what you are doing and when you will update", "Send the standard terms and conditions", "Tell them it is a known issue and close the ticket"], 1),
  S("sup", "Privacy", "A caller asks for the account details of another person who \"is my colleague\". What do you do?", ["Read the details if the caller sounds sure", "Refuse, explain why, and offer to help once the account owner contacts you or authorises it", "Send them by email", "Give only the last four digits"], 1),
  S("sup", "Metrics", "Reopen rate rises from 6% to 14% after a push for shorter calls. What does this suggest?", ["Customers love the new speed", "Cases are being closed before they are really solved", "The survey is wrong", "Nothing, reopen rate is unrelated"], 1),
  S("sup", "Policy", "A customer asks for a refund outside the policy window. You think it is fair. Best action?", ["Refund quietly", "Explain the policy, say what you can do, and escalate with the facts and your recommendation", "Refuse without explanation", "Ask them to cancel and reorder"], 1),
  S("sup", "Prioritisation", "Which ticket first? A: cosmetic bug, VIP customer  B: payments failing for 40 customers  C: password reset  D: feature request", ["A", "B", "C", "D"], 1),
  S("sup", "Knowledge base", "Tags show 30% of tickets this month are \"cannot log in\". Best response?", ["Hire more agents", "Find the root cause, fix or document it, and publish a clear article", "Tell agents to close them faster", "Ignore it, tags are unreliable"], 1),
  S("sup", "Maths", "600 tickets, 18% reopened. After a fix, reopens fall to 9%. How many fewer reopened tickets is that?", ["27", "54", "108", "81"], 1),
  S("sup", "Writing", "Which sentence is best in a reply about a delay?", ["Unfortunately that is not our fault.", "I am sorry the delivery is late. It is now with the courier and I will email you tomorrow by 3 pm with the new date.", "You should have ordered earlier.", "We are looking into it."], 1),
  S("sup", "Accuracy", "You are not sure of the answer to a technical question and the customer is waiting. What is right?", ["Guess confidently to save time", "Say you will confirm, check the knowledge base or a colleague, and give a time for the answer", "Transfer without notes", "Tell them to search online"], 1),
  S("sup", "Quality", "Handle time fell by 20% but CSAT fell by 15%. Which action is best?", ["Reward the faster agents", "Review sample conversations, find where quality dropped, then rebalance targets", "Remove CSAT", "Hide the numbers"], 1),
  M("sup", "Escalation", "A good escalation note includes ALL of:", ["What the customer reported and the impact", "Steps already tried and their results", "Account details needed to continue, and the customer's deadline", "Your opinion that the customer is difficult"], [0, 1, 2]),
  S("sup", "SLA", "First-response SLA is 1 hour and 92% of tickets meet it. Of 1,500 tickets, how many missed it?", ["92", "120", "150", "180"], 1),
  T("sup", "Scenario", "A customer says an agent promised a free upgrade that is not in the notes. They are angry. Write what you do, step by step, and the exact message you send (about 150 words)."),
];

/* ------------------------------------------------------------------ Finance ------------------------------------------------------------------ */
n = 0;
const FIN: Question[] = [
  S("fin", "Accruals", "Services were received in December but invoiced in January. The December accounts should:", ["Ignore it until the invoice arrives", "Record the expense and a liability (accrual)", "Record cash paid", "Record revenue"], 1),
  S("fin", "Depreciation", "An asset costs 120,000, residual value 12,000, life 6 years, straight line. Book value after 30 months?", ["75,000", "81,000", "90,000", "102,000"], 0),
  S("fin", "Double entry", "A customer pays an invoice that was recorded earlier. The entry is:", ["Debit Accounts Receivable, credit Bank", "Debit Bank, credit Accounts Receivable", "Debit Revenue, credit Bank", "Debit Bank, credit Revenue"], 1),
  S("fin", "Ratios", "Current assets 500, inventory 200, current liabilities 250. What is the quick ratio?", ["2.0", "1.2", "0.8", "1.0"], 1),
  S("fin", "Bank reconciliation", "Cash book 52,000. Bank statement 49,500. Cheques issued but not cleared 3,000. Deposits in transit 500. Result?", ["Reconciled", "Not reconciled: 5,000 unexplained, cash book is higher", "Not reconciled: 2,500 unexplained", "Not reconciled: 3,500 unexplained"], 1),
  S("fin", "Foreign exchange", "A receivable of USD 10,000 was booked at 280 PKR per USD and paid when the rate was 283. What is the result?", ["Realised exchange loss of 30,000", "Realised exchange gain of 30,000", "Unrealised gain of 3,000", "No effect"], 1),
  S("fin", "Controls", "The same person creates vendors and approves their payments. This is:", ["A normal efficiency", "A segregation-of-duties weakness; split the roles or add an independent approval", "Required by auditors", "Acceptable below 10,000"], 1),
  S("fin", "Controls", "Which control best prevents duplicate vendor payments?", ["Paying from emailed PDFs", "A system check on vendor + invoice number + amount before payment", "Paying only on Fridays", "Asking vendors to be careful"], 1),
  S("fin", "Margins", "Revenue 800, cost of sales 560, operating expenses 120. Operating margin?", ["15%", "30%", "20%", "25%"], 0),
  S("fin", "Break-even", "Fixed costs 90,000; price 50; variable cost 30 per unit. Break-even volume?", ["3,000", "4,500", "1,800", "9,000"], 1),
  S("fin", "Revenue recognition", "A 12,000 annual subscription is paid on 1 October. At 31 December, how much is deferred revenue?", ["12,000", "9,000", "3,000", "0"], 1),
  S("fin", "Working capital", "Receivables 150,000 and annual credit sales 900,000. What is DSO (365-day year)?", ["41 days", "61 days", "81 days", "30 days"], 1),
  T("fin", "Investigation", "The ledger and the payment provider's settlement report differ by 4% and nobody can explain it. Write the steps you would take, in order, and what evidence you would keep (about 150 words)."),
];

/* ------------------------------------------------------------------ HR ------------------------------------------------------------------ */
n = 0;
const HRT: Question[] = [
  S("hr", "Selection", "Which interview method predicts job performance best?", ["Unstructured chat", "Structured interview: same job-related questions, scored with a rubric", "Gut feeling after the first minute", "Asking about hobbies"], 1),
  S("hr", "Metrics", "18 people left during the year; average headcount was 120. Turnover rate?", ["10%", "15%", "18%", "20%"], 1),
  S("hr", "Pay", "An employee earns 80,000 and the grade midpoint is 100,000. Compa-ratio?", ["0.8", "1.25", "0.2", "0.9"], 0),
  S("hr", "Bias", "An interviewer scores a candidate high mainly because they attended the same university. This is:", ["Halo effect", "Affinity (similarity) bias", "Recency bias", "Anchoring"], 1),
  S("hr", "Fairness", "Pass rates on a test: Group A 60%, Group B 42%. Under the four-fifths rule, what is the finding?", ["No concern, 42% is above 40%", "Ratio 0.70 is below 0.80, so possible adverse impact; review the test", "Ratio 1.43, fine", "The rule only applies to interviews"], 1),
  S("hr", "Performance", "Before ending employment for poor performance, the best practice is:", ["Act quickly to avoid delay", "Set clear written expectations, give support and time, document it consistently, then decide", "Ask colleagues to sign complaints", "Transfer the person silently"], 1),
  S("hr", "Confidentiality", "A manager outside the reporting line asks for an employee's salary \"to compare\". You:", ["Send it, they are a manager", "Decline, explain the access rule, and offer anonymised ranges if appropriate", "Send it without the name", "Post it on the team channel"], 1),
  S("hr", "Metrics", "Time-to-hire is best defined as:", ["From job approval to the candidate's first day", "From the candidate's application (or first contact) to offer acceptance", "From job post to job close", "Interview length"], 1),
  S("hr", "Metrics", "25 offers were made and 17 accepted. Offer acceptance rate?", ["60%", "68%", "72%", "75%"], 1),
  S("hr", "Onboarding", "Which is the stronger onboarding practice?", ["A first-day welcome only", "A 30/60/90-day plan with owners, check-ins and role goals agreed with the manager", "Self-study for a month", "Unpaid trial week"], 1),
  M("hr", "Records", "Which are good reasons to restrict candidate data to a small group? Select ALL.", ["It may include personal and sensitive information", "Misuse can harm candidates and the company", "Law and policy require data to be limited to those who need it", "It makes meetings shorter"], [0, 1, 2]),
  S("hr", "Probation", "A probation review should be:", ["Skipped when the manager is busy", "Scheduled in advance with written goals, evidence and a documented outcome", "Done by email only on the last day", "Done by the new hire alone"], 1),
  T("hr", "Scenario", "Two equally qualified finalists remain: one is an internal referral of a director. Describe how you keep the decision fair and documented (about 150 words)."),
];

/* ------------------------------------------------------------------ IT / software ------------------------------------------------------------------ */
n = 0;
const IT: Question[] = [
  S("it", "Complexity", "for (i = 0; i < n; i++) for (j = 1; j < n; j *= 2) work(); What is the time complexity?", ["O(n)", "O(n log n)", "O(n^2)", "O(log n)"], 1),
  S("it", "SQL", "A LEFT JOIN from orders to payments is followed by WHERE payments.status = 'paid'. What happens?", ["Unpaid orders still appear with NULLs", "Orders without a matching paid payment are removed, so it behaves like an inner join", "The query fails", "Only duplicate rows are removed"], 1),
  M("it", "HTTP", "Select ALL idempotent HTTP methods.", ["GET", "POST", "PUT", "DELETE"], [0, 2, 3]),
  S("it", "Security", "The most effective defence against SQL injection is:", ["Escaping quotes by hand", "Parameterised queries / prepared statements", "Hiding the error page", "Blocking the word SELECT"], 1),
  S("it", "Git", "Why should you not rebase a branch other people already pulled?", ["Rebase is slower", "It rewrites history, so their copies diverge and conflict", "Rebase deletes the remote", "It is only allowed by admins"], 1),
  S("it", "Concurrency", "Two requests read a counter, add 1 and write it back, and increments are lost. Best fix?", ["Add more servers", "Use an atomic update or a lock / transaction", "Add a delay", "Cache the value"], 1),
  S("it", "Caching", "A hot cache key expires and 5,000 requests hit the database at once. Which mitigation fits?", ["Request coalescing and jittered expiry times", "Shorter TTL on every key", "Remove the cache", "Larger database page size"], 0),
  S("it", "APIs", "A mobile app retries a payment call after a timeout. How do you avoid charging twice?", ["Tell users not to retry", "Require an idempotency key and return the first result for repeats", "Add a longer timeout only", "Log the attempts"], 1),
  S("it", "Databases", "A composite index on (a, b). Which query uses it most effectively?", ["WHERE b = 5", "WHERE a = 3 AND b = 5", "WHERE b > 1 ORDER BY a", "WHERE a + 1 = 4"], 1),
  S("it", "Numbers", "In most languages, why is 0.1 + 0.2 === 0.3 false?", ["A parser bug", "Binary floating point cannot represent these decimals exactly", "Integer overflow", "Operator precedence"], 1),
  S("it", "HTTP", "A user is signed in but not allowed to open a resource. Correct status?", ["401", "403", "404", "500"], 1),
  S("it", "Linux", "Which command shows which process listens on which TCP port?", ["ss -ltnp", "ls -l /port", "top -p", "df -h"], 0),
  S("it", "Messaging", "A queue gives at-least-once delivery. What must consumers be?", ["Slow", "Idempotent, so duplicates do no harm", "Single-threaded", "Stateless only"], 1),
  S("it", "Design", "Which is the best reason to add a database transaction?", ["To make queries shorter", "To make several changes succeed or fail together", "To avoid indexes", "To encrypt data"], 1),
  T("it", "Design", "Design rate limiting for a public job-application form that bots attack: describe the limits, what you store, and how real people are protected (about 120 words)."),
];

/* ------------------------------------------------------------------ Sales / business ------------------------------------------------------------------ */
n = 0;
const SAL: Question[] = [
  S("sal", "Funnel", "2,000 leads: 10% become MQL, 30% of those SQL, 25% of those are won. How many wins?", ["10", "15", "20", "30"], 1),
  S("sal", "Discounting", "Price 100, cost 70. After a 20% discount, how much must unit volume grow to keep the same total profit?", ["1.25 times", "2 times", "3 times", "4 times"], 2),
  S("sal", "Forecast", "Pipeline: 100,000 at 20%, 50,000 at 50%, 20,000 at 90%. Weighted forecast?", ["63,000", "70,000", "170,000", "52,000"], 0),
  S("sal", "Objections", "\"A competitor is 20% cheaper.\" Best reply?", ["Match the price at once", "Ask what is included, compare total cost and outcomes, then explain the difference in value", "Say they are lower quality", "End the call"], 1),
  S("sal", "Unit economics", "CAC is 6,000 and each customer brings 500 gross profit a month. Payback period?", ["6 months", "12 months", "18 months", "24 months"], 1),
  S("sal", "Retention", "Monthly churn is 5%. About what share of customers remains after 12 months?", ["40%", "54%", "60%", "95%"], 1),
  S("sal", "Ethics", "A client asks you to promise a feature that is not planned. You:", ["Promise it to win the deal", "Say what exists today, what is only planned, and agree a written scope", "Avoid the question", "Promise it verbally only"], 1),
  S("sal", "Negotiation", "Which trade is best when asked for a bigger discount?", ["Give it for free", "Give it in return for volume, term length or prepayment", "Refuse without a reason", "Offer a discount to all customers"], 1),
  S("sal", "Quota", "Quota is 400,000 and you closed 310,000. Attainment?", ["72.5%", "77.5%", "80%", "90%"], 1),
  S("sal", "Qualification", "Which signal most strongly shows a deal is real?", ["The contact likes you", "A named budget owner, a date, and a defined next step", "A long email thread", "A request for a free trial"], 1),
  T("sal", "Account plan", "You inherit a client who has not ordered for 9 months. Write your first 30-day plan with the messages you would send (about 150 words)."),
];

/* ------------------------------------------------------------------ General reasoning (any role) ------------------------------------------------------------------ */
n = 0;
const GEN: Question[] = [
  S("gen", "Sequence", "3, 7, 15, 31, ?", ["47", "62", "63", "64"], 2),
  S("gen", "Work rate", "A finishes a job in 6 hours and B in 3 hours. Together they take:", ["1.5 hours", "2 hours", "4.5 hours", "3 hours"], 1),
  S("gen", "Percentages", "A price rises by 25% and then falls by 20%. The net change is:", ["+5%", "0%", "-5%", "+2%"], 1),
  S("gen", "Logic", "All X are Y. Some Y are Z. Which must be true?", ["Some X are Z", "No X are Z", "None of the other statements must be true", "All Z are X"], 2),
  S("gen", "Ages", "A father is three times as old as his son. In 12 years he will be twice as old. How old is the son now?", ["10", "12", "14", "16"], 1),
  S("gen", "Probability", "Two fair dice are rolled. Probability the sum is 9?", ["1/12", "1/9", "1/6", "1/8"], 1),
  S("gen", "Speed", "You drive 60 km/h out and 40 km/h back over the same road. Average speed for the trip?", ["50", "48", "46", "52"], 1),
  S("gen", "Calendar", "The day after tomorrow is Monday. What was yesterday?", ["Thursday", "Friday", "Saturday", "Sunday"], 1),
  S("gen", "Detail", "How many of these pairs are exactly identical? R8T4-91X / R8T4-91X, M3Q7-55L / M3Q7-55I, K2P9-08B / K2P9-08B, Z6N1-73D / Z6M1-73D", ["1", "2", "3", "4"], 1),
  S("gen", "Interest", "1,000 at 10% compound interest per year for 3 years becomes:", ["1,300", "1,331", "1,300.10", "1,360"], 1),
  S("gen", "Mixtures", "20 L of a mixture is 40% acid. How much water must be added to make it 25% acid?", ["8 L", "12 L", "10 L", "15 L"], 1),
  S("gen", "Critical thinking", "Support tickets fell 30% after a chatbot launch. Which fact do you most need to say it worked?", ["The chatbot's name", "Whether customers' problems were actually solved and satisfaction held, rather than people giving up", "The cost of the chatbot", "The colour of the widget"], 1),
  S("gen", "Reading", "\"Few agents missed the target\" most nearly means:", ["Almost nobody hit it", "Most agents hit it", "Exactly half hit it", "No one hit it"], 1),
  T("gen", "Writing", "In 80 words, explain to a new colleague why accurate handover notes matter and what a good note contains.", 4),
];

const mk = (key: string, title: string, track: string, durationMin: number, passPct: number, questions: Question[]): Assessment => ({ key, title, track, durationMin, passPct, instructions: RULES, questions });
export const BUILT_IN: Assessment[] = [
  mk("noc", "NOC engineer (network and SMS operations)", "NOC", 60, 70, NOC),
  mk("operations", "Operations (process, SLA and analysis)", "Operations", 55, 70, OPS),
  mk("support", "Customer support and service", "Support", 40, 70, SUP),
  mk("finance", "Finance and accounting", "Finance", 45, 70, FIN),
  mk("hr", "Human resources", "HR", 40, 70, HRT),
  mk("it", "IT and software", "IT", 50, 70, IT),
  mk("sales", "Sales and business", "Sales", 40, 70, SAL),
  mk("general", "General reasoning and writing (any role)", "General", 35, 65, GEN),
];
export const TRACKS = BUILT_IN.map((a) => ({ key: a.key, title: a.title }));
export const builtIn = (key: string): Assessment | undefined => BUILT_IN.find((a) => a.key === key);
