// @ts-nocheck -- loosely typed API payloads
/**
 * My day: everything that is waiting for THIS person today, from live records, arranged for their role.
 * Same data as before (meetings, notices, chats, tickets, alarms, tasks) plus role blocks (HR, Finance, CEO / Director). Counts match the sidebar badges.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { AlertTriangle, Bell, CalendarDays, CheckCircle2, MessageSquare, UserRound } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { slaState } from "@/lib/sla";
import { toolbarButtonClass } from "@/components/toolbar-bits";
import { MyDevices } from "@/components/device-security";
import { poll } from "@/lib/poll";
import WorkspaceTasks from "@/components/workspace-tasks";
import { useCurrentMemberState } from "@/hooks/use-current-member";
import { deriveWorkspace } from "@/hooks/use-nav-badges";
import { fmtCount } from "@/components/nav-badge";
import { StatusTag, type StatusTone } from "@/design-system/primitives";

const ROLE = { member: "NOC agent", admin: "Operations Manager", super_admin: "Senior Operations Manager", director: "Director Operations", ceo: "CEO", superadmin: "Cloud Administrator", finance_manager: "Finance Manager", hr_manager: "HR Manager", read_only_member: "Read-only member" };
const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
const rowTone = (tone: string): StatusTone =>
  tone === "overdue" || tone === "critical" || tone === "urgent" ? "danger" : tone === "high" ? "warning" : "info";

const Row = ({ to, title, sub, tone }: { to: string; title: string; sub?: string; tone?: string }) => (
  <li>
    <Link href={to} className="hx-row">
      <span className="min-w-0">
        <strong className="block truncate">{title}</strong>
        {sub && <span className="block truncate text-muted-foreground tabular-nums">{sub}</span>}
      </span>
      {tone && <StatusTag tone={rowTone(tone)} dot>{tone}</StatusTag>}
    </Link>
  </li>
);
const Section = ({ title, count, to, children, empty }: any) => (
  <section className="hx-card" aria-label={title}>
    <header className="hx-card-head"><h2>{title}{count > 0 && <span className="nb nb-inline tabular-nums">{fmtCount(count)}</span>}</h2>{to && <Link href={to} className="hx-link">Open</Link>}</header>
    {count === 0 ? <p className="hx-empty"><CheckCircle2 size={16} aria-hidden="true" /> {empty}</p> : <ul className="hx-rows">{children}</ul>}
  </section>
);
const Tile = ({ to, icon: Icon, label, n, warn, hint }: any) => (
  <Link href={to} className={`hx-tile${n > 0 ? (warn ? " is-warn" : " is-on") : ""}`}>
    <span className="hx-tile-icon"><Icon size={18} aria-hidden="true" /></span>
    <strong className="tabular-nums">{fmtCount(n)}</strong>
    <span>{label}</span>
    {hint && <small className="tabular-nums">{hint}</small>}
  </Link>
);

export default function MyWorkspace() {
  const { member } = useCurrentMemberState();
  const role = String(member?.role ?? "");
  const opts = { refetchInterval: poll(30000), retry: false };
  const meetings = useQuery({ queryKey: ["ws", "meetings"], queryFn: () => apiFetch<any[]>("/meetings"), ...opts });
  const notices = useQuery({ queryKey: ["ws", "notices"], queryFn: () => apiFetch<any[]>("/notices"), ...opts });
  const acks = useQuery({ queryKey: ["ws", "acks"], queryFn: () => apiFetch<any[]>("/notices/acknowledgements"), ...opts });
  const chats = useQuery({ queryKey: ["ws", "chats"], queryFn: () => apiFetch<any[]>("/chat/conversations"), ...opts });
  const tickets = useQuery({ queryKey: ["ws", "tickets"], queryFn: () => apiFetch<any[]>("/support/tickets"), ...opts });
  const alarms = useQuery({ queryKey: ["ws", "alarms"], queryFn: () => apiFetch<any>("/v1/alarms"), ...opts });
  const tasks = useQuery({ queryKey: ["ws", "my-tasks"], queryFn: () => apiFetch<any>("/tasks?scope=mine"), ...opts });
  const isHr = ["ceo", "superadmin"].includes(role), isFin = ["ceo", "superadmin"].includes(role);
  const hr = useQuery({ queryKey: ["ws", "hr"], queryFn: () => apiFetch<any>("/hr/overview"), enabled: isHr, ...opts });
  const rec = useQuery({ queryKey: ["ws", "rec"], queryFn: () => apiFetch<any>("/recruitment/overview"), enabled: role === "ceo", ...opts });
  const fin = useQuery({ queryKey: ["ws", "fin"], queryFn: () => apiFetch<any>("/finance/overview"), enabled: isFin, ...opts });
  const all = [meetings, notices, acks, chats, tickets, alarms];

  const d = useMemo(() => deriveWorkspace({ meetings: meetings.data, notices: notices.data, acks: acks.data, chats: chats.data, tickets: tickets.data, alarms: alarms.data, tasks: tasks.data, hr: hr.data, rec: rec.data, fin: fin.data }, role),
    [meetings.data, notices.data, acks.data, chats.data, tickets.data, alarms.data, tasks.data, hr.data, rec.data, fin.data, role]);
  const overdue = d.openTickets.filter((t: any) => slaState(t.createdAt, t.priority, t.status)?.tone === "overdue");
  const failed = all.filter((q) => q.isError).length;
  const loading = all.some((q) => q.isLoading);
  const updated = Math.max(...[...all, tasks].map((q) => q.dataUpdatedAt || 0));
  const refresh = () => [...all, tasks, hr, rec, fin].forEach((q) => { if (q.isFetched || !q.isLoading) void q.refetch(); });
  const waiting = d.nav["/workspace"].n;

  return (
    <div className="hx-page">
      <header className="hx-hero">
        <span className="hx-hero-icon"><UserRound size={26} aria-hidden="true" /></span>
        <div className="hx-hero-text">
          <h1>{greeting()}{member?.name ? `, ${String(member.name).split(" ")[0]}` : ""}</h1>
          <p className="tabular-nums">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })} · <span className="font-semibold text-foreground">{ROLE[role] ?? "Team member"}</span></p>
          <p className="hx-hero-sub tabular-nums">{waiting > 0 ? `${waiting} thing${waiting === 1 ? "" : "s"} need${waiting === 1 ? "s" : ""} you today.` : "You are all caught up."}{updated ? ` Updated ${new Date(updated).toLocaleTimeString()}.` : ""}</p>
        </div>
        <button type="button" className={toolbarButtonClass} onClick={refresh}>Refresh</button>
      </header>

      {failed > 0 && <p role="alert" className="hx-alert">{failed} section{failed === 1 ? "" : "s"} could not load, so the lists below may be incomplete.</p>}

      <div className="hx-tiles" aria-label="Summary">
        <Tile to="/notices" icon={Bell} label="Notices to read" n={d.toAck.length} />
        <Tile to="/chat" icon={MessageSquare} label="Unread messages" n={d.unreadMessages} />
        <Tile to="/meetings" icon={CalendarDays} label="Meetings in 24 h" n={d.soon.length} />
        <Tile to="/tasks" icon={CheckCircle2} label="My open tasks" n={d.myTasks.length} warn={d.overdueTasks.length > 0} hint={d.overdueTasks.length ? `${d.overdueTasks.length} overdue` : ""} />
        <Tile to="/tickets" icon={Bell} label="Open tickets" n={d.openTickets.length} warn={overdue.length > 0} hint={overdue.length ? `${overdue.length} past target` : ""} />
        <Tile to="/alarms" icon={AlertTriangle} label="Alarms firing" n={d.firing} warn />
      </div>

      {(isHr || isFin) && (
        <section className="hx-card" aria-label="For your role">
          <header className="hx-card-head"><h2>For your role · {ROLE[role]}</h2></header>
          <div className="hx-tiles hx-tiles-flat">
            {isHr && <Tile to="/hr" icon={UserRound} label="Leave waiting for a decision" n={d.leaveWaiting} />}
            {isHr && <Tile to="/hr" icon={UserRound} label="Active applications" n={Number(rec.data?.applications?.active ?? 0)} />}
            {(role === "ceo" || role === "director") && <Tile to="/hr" icon={CheckCircle2} label="Vacancies to approve" n={d.vacanciesPending} warn />}
            {isFin && <Tile to="/finance" icon={CheckCircle2} label="Expenses to decide" n={d.expensesWaiting} />}
            {isFin && <Tile to="/finance" icon={AlertTriangle} label="Overdue invoices" n={d.invoicesOverdue} warn />}
          </div>
          {(isHr && hr.isError) || (isFin && fin.isError) ? <p className="hx-empty">Some role figures could not load right now.</p> : null}
        </section>
      )}

      {loading && !updated ? <p role="status" className="hx-empty">Loading…</p> : (
        <div className="hx-grid">
          <Section title="Upcoming meetings (7 days)" count={d.upcoming.length} to="/meetings" empty="No meetings in the next 7 days.">
            {d.upcoming.slice(0, 6).map((m: any) => <Row key={m.id} to="/meetings" title={m.title} sub={new Date(m.scheduledAt).toLocaleString()} tone={m.rsvpStatus || undefined} />)}
          </Section>
          <Section title="Notices to acknowledge" count={d.toAck.length} to="/notices" empty="You have acknowledged every notice.">
            {d.toAck.slice(0, 6).map((n: any) => <Row key={n.id} to="/notices" title={n.title} sub={n.body} tone={n.priority !== "normal" ? n.priority : undefined} />)}
          </Section>
          <Section title="Unread chats" count={d.unreadChats.length} to="/chat" empty="No unread messages.">
            {d.unreadChats.slice(0, 6).map((c: any) => <Row key={c.id} to="/chat" title={c.name || "Conversation"} sub={`${c.unreadCount} unread`} />)}
          </Section>
          <Section title="Open tickets (whole queue)" count={d.openTickets.length} to="/tickets" empty="No open tickets.">
            {overdue.length > 0 && <Row to="/tickets" title={`${overdue.length} past the response target`} tone="overdue" />}
            {d.openTickets.slice(0, 5).map((t: any) => <Row key={t.id} to={`/tickets?ticket=${t.id}`} title={t.subject || `Ticket #${t.id}`} sub={`${t.dtReference ?? `#${t.id}`} · ${t.priority}`} />)}
          </Section>
          {d.firing > 0 && (
            <Section title="Alarms firing" count={d.firing} to="/alarms" empty="">
              {(alarms.data?.alarms ?? []).filter((a: any) => a.status === "firing").slice(0, 5).map((a: any) => <Row key={a.id} to="/alarms" title={a.host || "unknown host"} sub={a.summary} tone={a.severity} />)}
            </Section>
          )}
        </div>
      )}
      <WorkspaceTasks />
      <MyDevices />
      <p className="hx-note">Ticket counts cover the whole queue because tickets are not assigned to individuals in this system. Your tasks and deadlines are on the Tasks page.</p>
    </div>
  );
}
