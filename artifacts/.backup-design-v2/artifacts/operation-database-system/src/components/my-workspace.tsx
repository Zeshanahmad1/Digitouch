// @ts-nocheck -- loosely typed API payloads
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { apiFetch } from "@/lib/api-fetch";
import { slaState } from "@/lib/sla";
import { toolbarButtonClass } from "@/components/toolbar-bits";
import { MyDevices } from "@/components/device-security";
import { poll } from "@/lib/poll";
import WorkspaceTasks from "@/components/workspace-tasks";

const card = "rounded-xl border border-border bg-card";
const Row = ({ to, title, sub, tone }: { to: string; title: string; sub?: string; tone?: string }) => (
  <li><Link href={to} className="flex items-start justify-between gap-3 px-4 py-2.5 text-xs hover:bg-muted/40"><span className="min-w-0"><strong className="block truncate">{title}</strong>{sub && <span className="block truncate text-muted-foreground">{sub}</span>}</span>{tone && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-bold">{tone}</span>}</Link></li>
);
const Section = ({ title, count, to, children, empty }: any) => (
  <section className={card} aria-label={title}>
    <div className="flex items-center justify-between border-b border-border px-4 py-3"><h2 className="text-sm font-extrabold">{title} <span className="ml-1 font-mono text-xs text-muted-foreground">{count}</span></h2>{to && <Link href={to} className="text-[11px] font-bold text-primary underline">Open</Link>}</div>
    {count === 0 ? <p className="px-4 py-6 text-center text-xs text-muted-foreground">{empty}</p> : <ul className="divide-y divide-border">{children}</ul>}
  </section>
);

/** Everything that needs this person today, assembled from the live records they are allowed to see. */
export default function MyWorkspace() {
  const opts = { refetchInterval: poll(30000), retry: 1 };
  const meetings = useQuery({ queryKey: ["ws", "meetings"], queryFn: () => apiFetch<any[]>("/meetings"), ...opts });
  const notices = useQuery({ queryKey: ["ws", "notices"], queryFn: () => apiFetch<any[]>("/notices"), ...opts });
  const acks = useQuery({ queryKey: ["ws", "acks"], queryFn: () => apiFetch<any[]>("/notices/acknowledgements"), ...opts });
  const chats = useQuery({ queryKey: ["ws", "chats"], queryFn: () => apiFetch<any[]>("/chat/conversations"), ...opts });
  const tickets = useQuery({ queryKey: ["ws", "tickets"], queryFn: () => apiFetch<any[]>("/support/tickets"), ...opts });
  const alarms = useQuery({ queryKey: ["ws", "alarms"], queryFn: () => apiFetch<any>("/v1/alarms"), ...opts });
  const all = [meetings, notices, acks, chats, tickets, alarms];

  const upcoming = useMemo(() => (meetings.data ?? []).filter((m: any) => !m.cancelled && Date.parse(m.scheduledAt) >= Date.now() - 30 * 60_000 && Date.parse(m.scheduledAt) <= Date.now() + 7 * 86_400_000).sort((a: any, b: any) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt)), [meetings.data]);
  const acked = new Set((acks.data ?? []).map((a: any) => Number(a.noticeId)));
  const toAck = (notices.data ?? []).filter((n: any) => !acked.has(Number(n.id)));
  const unreadChats = (chats.data ?? []).filter((c: any) => Number(c.unreadCount) > 0);
  const openTickets = (tickets.data ?? []).filter((t: any) => t.status !== "resolved");
  const overdue = openTickets.filter((t: any) => slaState(t.createdAt, t.priority, t.status)?.tone === "overdue");
  const failed = all.filter((q) => q.isError).length;
  const loading = all.some((q) => q.isLoading);
  const updated = Math.max(...all.map((q) => q.dataUpdatedAt || 0));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="text-lg font-extrabold">My day</h1><p className="text-xs text-muted-foreground">Everything waiting for you, from live records. {updated ? `Updated ${new Date(updated).toLocaleTimeString()}.` : ""}</p></div>
        <button type="button" className={toolbarButtonClass} onClick={() => all.forEach((q) => void q.refetch())}>Refresh</button>
      </div>
      {failed > 0 && <p role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">{failed} section{failed === 1 ? "" : "s"} could not load, so the lists below may be incomplete.</p>}
      {loading && !updated ? <p role="status" className="text-xs text-muted-foreground">Loading…</p> : (
        <div className="grid gap-5 lg:grid-cols-2">
          <Section title="Upcoming meetings (7 days)" count={upcoming.length} to="/meetings" empty="No meetings in the next 7 days.">
            {upcoming.slice(0, 6).map((m: any) => <Row key={m.id} to="/meetings" title={m.title} sub={new Date(m.scheduledAt).toLocaleString()} tone={m.rsvpStatus || undefined} />)}
          </Section>
          <Section title="Notices to acknowledge" count={toAck.length} to="/notices" empty="You have acknowledged every notice.">
            {toAck.slice(0, 6).map((n: any) => <Row key={n.id} to="/notices" title={n.title} sub={n.body} tone={n.priority !== "normal" ? n.priority : undefined} />)}
          </Section>
          <Section title="Unread chats" count={unreadChats.length} to="/chat" empty="No unread messages.">
            {unreadChats.slice(0, 6).map((c: any) => <Row key={c.id} to="/chat" title={c.name || "Conversation"} sub={`${c.unreadCount} unread`} />)}
          </Section>
          <Section title="Open tickets (whole queue)" count={openTickets.length} to="/tickets" empty="No open tickets.">
            {overdue.length > 0 && <Row to="/tickets" title={`${overdue.length} past the response target`} tone="overdue" />}
            {openTickets.slice(0, 5).map((t: any) => <Row key={t.id} to={`/tickets?ticket=${t.id}`} title={t.subject || `Ticket #${t.id}`} sub={`${t.dtReference ?? `#${t.id}`} · ${t.priority}`} />)}
          </Section>
          {alarms.data && alarms.data.counts.firing > 0 && (
            <Section title="Alarms firing" count={alarms.data.counts.firing} to="/alarms" empty="">
              {alarms.data.alarms.filter((a: any) => a.status === "firing").slice(0, 5).map((a: any) => <Row key={a.id} to="/alarms" title={a.host || "unknown host"} sub={a.summary} tone={a.severity} />)}
            </Section>
          )}
        </div>
      )}
      <WorkspaceTasks />
      <MyDevices />
      <p className="text-[11px] text-muted-foreground">Ticket counts cover the whole queue because tickets are not assigned to individuals in this system. Your tasks and deadlines are on the Tasks page.</p>
    </div>
  );
}
