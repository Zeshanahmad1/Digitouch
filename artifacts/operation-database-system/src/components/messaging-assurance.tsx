// @ts-nocheck
import { Suspense, lazy, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  Edit3,
  History,
  KeyRound,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api-fetch";

const AssuranceInstantPanel = lazy(() => import("@/components/assurance-instant-panel"));
const AssuranceScope = lazy(() => import("@/components/assurance-scope"));

const STATUS_CLS: Record<string, string> = {
  successful: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  connected: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  running: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  delayed: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  pending: "bg-muted text-muted-foreground",
  scheduled: "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
  failed: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
  inconclusive: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  cancelled: "bg-muted text-muted-foreground",
};

const HTTP_PRESETS = [
  { id: "custom", label: "Generic JSON", url: "https://api.example.com/sms/send", body: '{"to":"{to}","from":"{from}","text":"{text}","ref":"{ref}"}' },
  { id: "vonage", label: "Vonage / Nexmo JSON", url: "https://rest.nexmo.com/sms/json", body: '{"to":"{to}","from":"{from}","text":"{text}","client-ref":"{ref}"}' },
  { id: "plivo", label: "Plivo SMS JSON", url: "https://api.plivo.com/v1/Account/AUTH_ID/Message/", body: '{"dst":"{to}","src":"{from}","text":"{text}"}' },
  { id: "telnyx", label: "Telnyx Messaging v2", url: "https://api.telnyx.com/v2/messages", body: '{"to":"{to}","from":"{from}","text":"{text}"}' },
];

export default function MessagingAssurance() {
  const [tab, setTab] = useState("quick-test");
  const meQ = useQuery({
    queryKey: ["assurance-me"],
    queryFn: () => apiFetch<any>("/assurance/me"),
  });

  const tabs = [
    ["quick-test", "Instant Call & SMS"],
    ["campaigns", "Campaigns & Runs"],
    ["scope", "Test Scope"],
    ["connections", "Providers & Vault"],
    ["nodes", "SIM Nodes"],
    ["grants", "Integrations & Grants"],
    ["settings", "Policy Settings"],
    ["audit", "Audit Trail"],
  ];

  const perms = new Set(meQ.data?.permissions ?? []);

  return (
    <div className="tk-page space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="tk-title">Messaging Assurance</h1>
            {meQ.data?.profileLabel && (
              <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                {meQ.data.profileLabel}
              </span>
            )}
          </div>
          <p className="tk-muted text-xs">
            Direct instant Call &amp; SMS testing across all world E.164 countries and HMAC server-seeded numbers, multi-channel campaigns, encrypted provider vault, SIM node fleet, and tamper-evident audit chain.
          </p>
        </div>

        <div className="ca-tabs flex-wrap" role="tablist">
          {tabs.map(([k, l]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              className={tab === k ? "is-active" : ""}
              onClick={() => setTab(k)}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      <Suspense
        fallback={
          <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground">
            <Loader2 className="animate-spin" size={16} /> Loading module...
          </div>
        }
      >
        {tab === "quick-test" && <AssuranceInstantPanel />}
        {tab === "campaigns" && <CampaignsTab perms={perms} />}
        {tab === "scope" && <AssuranceScope />}
        {tab === "connections" && <ConnectionsTab />}
        {tab === "nodes" && <NodesTab />}
        {tab === "grants" && <IntegrationsGrantsTab perms={perms} />}
        {tab === "settings" && <SettingsTab />}
        {tab === "audit" && <AuditTab />}
      </Suspense>
    </div>
  );
}

/* ============================================================================
   TAB 2: CAMPAIGNS & RUNS
   ============================================================================ */
function CampaignsTab({ perms }: { perms: Set<string> }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["assurance-campaigns"],
    queryFn: () => apiFetch<{ campaigns: any[]; settings: any; can: any; me: number; channels: any[] }>("/assurance/campaigns"),
    refetchInterval: 10_000,
  });

  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("all");
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["assurance-campaigns"] });
    qc.invalidateQueries({ queryKey: ["assurance-audit"] });
    if (detailId) qc.invalidateQueries({ queryKey: ["assurance-campaign-detail", detailId] });
  };

  const act = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: any }) =>
      apiFetch(url, { method: "POST", body: JSON.stringify(body ?? {}) }),
    onSuccess: (_data, vars) => {
      setFeedback({ ok: true, text: "Action completed." });
      if (vars.url.includes("/delete")) setSelectedIds([]);
      refresh();
    },
    onError: (e: Error) => setFeedback({ ok: false, text: e.message }),
  });

  const campaigns = q.data?.campaigns ?? [];
  const can = q.data?.can ?? {};
  const me = Number(q.data?.me ?? 0);
  const channels = q.data?.channels ?? [];

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return campaigns.filter((c: any) => {
      if (stateFilter !== "all" && c.state !== stateFilter) return false;
      if (s && !`${c.name} ${c.channel} ${c.country} ${c.createdBy}`.toLowerCase().includes(s)) return false;
      return true;
    });
  }, [campaigns, search, stateFilter]);

  if (q.isLoading) {
    return (
      <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground">
        <Loader2 className="animate-spin" size={16} /> Loading campaigns...
      </div>
    );
  }

  return (
    <div className="space-y-4 text-xs">
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 font-medium ${
            feedback.ok
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)}><X size={14} /></button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="tk-input h-8 w-56"
            placeholder="Filter by name, channel, country..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select className="tk-input h-8" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
            <option value="all">All states</option>
            <option value="pending">Pending</option>
            <option value="scheduled">Scheduled</option>
            <option value="running">Running</option>
            <option value="delayed">Delayed</option>
            <option value="successful">Successful</option>
            <option value="failed">Failed</option>
            <option value="inconclusive">Inconclusive</option>
            <option value="cancelled">Cancelled</option>
          </select>
          {selectedIds.length > 0 && (
            <button
              type="button"
              className="tk-btn h-8 text-destructive border-destructive/30"
              disabled={act.isPending}
              onClick={() => act.mutate({ url: "/assurance/campaigns/delete", body: { ids: selectedIds } })}
            >
              <Trash2 size={13} /> Delete ({selectedIds.length})
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {can.export && (
            <a href={apiUrl("/assurance/campaigns.csv")} className="tk-btn h-8" download>
              <Download size={13} /> Export CSV
            </a>
          )}
          {can.create && (
            <button
              type="button"
              className="tk-btn tk-btn-primary h-8"
              onClick={() => { setEditing(null); setShowCreate(true); }}
            >
              <Plus size={13} /> New Campaign
            </button>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-border bg-card overflow-x-auto">
        {filtered.length === 0 ? (
          <p className="py-10 text-center text-muted-foreground">No assurance campaigns match the current filter.</p>
        ) : (
          <table className="tk-table w-full text-left">
            <thead>
              <tr>
                <th className="w-8">
                  <input
                    type="checkbox"
                    checked={filtered.length > 0 && selectedIds.length === filtered.length}
                    onChange={(e) => setSelectedIds(e.target.checked ? filtered.map((c: any) => c.id) : [])}
                  />
                </th>
                <th>Campaign</th>
                <th>Channel &amp; Profile</th>
                <th>Mode / Approval</th>
                <th>Targets / Runs</th>
                <th>Progress</th>
                <th>State</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c: any) => {
                const counts = c.counts ?? {};
                const mayRun = (can.execute && c.approval !== "pending" && c.approval !== "rejected") || (!can.execute && can.emergency);
                const mayApprove = can.approve && c.approval === "pending" && c.createdById !== me;
                return (
                  <tr key={c.id}>
                    <td>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(c.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, c.id] : prev.filter((id) => id !== c.id),
                          )
                        }
                      />
                    </td>
                    <td>
                      <button
                        type="button"
                        className="font-semibold text-left hover:underline text-primary"
                        onClick={() => setDetailId(c.id)}
                      >
                        {c.name}
                      </button>
                      <div className="text-[11px] text-muted-foreground">
                        by {c.createdBy} {c.country ? `· ${c.country}` : ""}
                      </div>
                    </td>
                    <td>
                      <span className="font-medium">{c.channelLabel || c.channel}</span>
                      <span className="text-muted-foreground"> · {c.profile}</span>
                    </td>
                    <td>
                      <span className="uppercase font-semibold">{c.mode}</span>
                      {c.approval !== "not_needed" && (
                        <div className="text-[11px] text-muted-foreground">
                          Approval: {c.approval} {c.approvedBy ? `by ${c.approvedBy}` : ""}
                        </div>
                      )}
                    </td>
                    <td className="tabular-nums">
                      {c.targets} target{c.targets === 1 ? "" : "s"} · {c.runs} run{c.runs === 1 ? "" : "s"}
                    </td>
                    <td className="tabular-nums text-[11px]">
                      <span className="text-emerald-600 dark:text-emerald-400">{counts.successful ?? 0} ok</span>
                      {" / "}
                      <span className="text-rose-600 dark:text-rose-400">{counts.failed ?? 0} fail</span>
                      {" / "}
                      <span>{counts.running ?? 0} active</span>
                    </td>
                    <td>
                      <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS_CLS[c.state] ?? "bg-muted text-foreground"}`}>
                        {c.state}
                      </span>
                    </td>
                    <td className="text-right space-x-1 whitespace-nowrap">
                      {mayApprove && (
                        <>
                          <button type="button" className="tk-btn h-7 px-2 text-emerald-700 dark:text-emerald-300" onClick={() => act.mutate({ url: `/assurance/campaigns/${c.id}/approve` })}>
                            Approve
                          </button>
                          <button type="button" className="tk-btn h-7 px-2 text-destructive" onClick={() => act.mutate({ url: `/assurance/campaigns/${c.id}/reject`, body: { note: "Rejected in console" } })}>
                            Reject
                          </button>
                        </>
                      )}
                      {mayRun && !c.cancelled && (
                        <button type="button" className="tk-btn tk-btn-primary h-7 px-2" onClick={() => act.mutate({ url: `/assurance/campaigns/${c.id}/run` })}>
                          <Play size={12} /> Run
                        </button>
                      )}
                      {!c.cancelled && (c.state === "running" || c.state === "delayed") && (
                        <button type="button" className="tk-btn h-7 px-2" onClick={() => act.mutate({ url: `/assurance/campaigns/${c.id}/cancel` })}>
                          <Square size={12} /> Cancel
                        </button>
                      )}
                      {can.create && (
                        <button type="button" className="tk-btn h-7 px-2" onClick={() => act.mutate({ url: `/assurance/campaigns/${c.id}/duplicate` })}>
                          <Copy size={12} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {(showCreate || editing) && (
        <CampaignFormModal
          channels={channels}
          initial={editing}
          onClose={() => { setShowCreate(false); setEditing(null); }}
          onSaved={() => { setShowCreate(false); setEditing(null); refresh(); }}
        />
      )}

      {detailId && (
        <CampaignDetailModal
          id={detailId}
          canExecute={Boolean(can.execute)}
          onEdit={(detail) => { setDetailId(null); setEditing(detail); }}
          onRetry={(testId) => act.mutate({ url: `/assurance/tests/${testId}/retry` })}
          onClose={() => setDetailId(null)}
        />
      )}
    </div>
  );
}

function CampaignFormModal({ channels, initial, onClose, onSaved }: any) {
  const inp = initial?.input ?? {};
  const [name, setName] = useState(inp.name ?? "");
  const [channel, setChannel] = useState(inp.channel ?? "sms");
  const [profile, setProfile] = useState(inp.profile ?? "otp");
  const [mode, setMode] = useState(inp.mode ?? "sandbox");
  const [targetsText, setTargetsText] = useState(Array.isArray(inp.targets) ? inp.targets.join("\n") : "");
  const [senderMode, setSenderMode] = useState(inp.senderMode ?? "fixed");
  const [senderId, setSenderId] = useState(inp.senderId ?? "DigiTouch");
  const [callerMode, setCallerMode] = useState(inp.callerMode ?? "rotate");
  const [callerId, setCallerId] = useState(inp.callerId ?? "");
  const [source, setSource] = useState(inp.source ?? "company");
  const [text, setText] = useState(inp.text ?? "");
  const [templateName, setTemplateName] = useState(inp.templateName ?? "hello_world");
  const [templateLanguage, setTemplateLanguage] = useState(inp.templateLanguage ?? "en_US");
  const [country, setCountry] = useState(inp.country ?? "");
  const [operator, setOperator] = useState(inp.operator ?? "");
  const [scheduleAt, setScheduleAt] = useState(inp.scheduleAt ? String(inp.scheduleAt).slice(0, 16) : "");
  const [repeatMinutes, setRepeatMinutes] = useState(inp.repeatMinutes ? String(inp.repeatMinutes) : "");
  const [maxRuns, setMaxRuns] = useState(String(inp.maxRuns ?? 10));
  const [scopeCheck, setScopeCheck] = useState<any>(null);
  const [err, setErr] = useState("");

  const sourcesQ = useQuery({
    queryKey: ["assurance-camp-sources", channel, profile],
    queryFn: () => apiFetch<{ options: any[] }>(`/assurance/sources?channel=${channel}&profile=${profile}`),
  });

  const activeChannel = channels.find((c: any) => c.id === channel);
  const profiles: string[] = activeChannel?.profiles ?? ["otp"];

  const checkScope = useMutation({
    mutationFn: () =>
      apiFetch<any>("/assurance/scope/check", {
        method: "POST",
        body: JSON.stringify({
          channel,
          profile,
          targets: targetsText.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean),
        }),
      }),
    onSuccess: (r) => setScopeCheck(r),
    onError: (e: Error) => setErr(e.message),
  });

  const save = useMutation({
    mutationFn: () =>
      apiFetch(initial ? `/assurance/campaigns/${initial.id}/edit` : "/assurance/campaigns", {
        method: "POST",
        body: JSON.stringify({
          name,
          channel,
          profile,
          mode,
          targets: targetsText,
          senderMode,
          senderId,
          callerMode,
          callerId,
          source,
          text,
          templateName,
          templateLanguage,
          country,
          operator,
          scheduleAt: scheduleAt ? new Date(scheduleAt).toISOString() : "",
          repeatMinutes: repeatMinutes ? Number(repeatMinutes) : 0,
          maxRuns: Number(maxRuns) || 10,
        }),
      }),
    onSuccess: () => onSaved(),
    onError: (e: Error) => setErr(e.message),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-xl border border-border bg-card p-6 space-y-4 text-xs shadow-2xl my-8">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold">{initial ? `Edit Campaign #${initial.id}` : "Create Assurance Campaign"}</h3>
          <button type="button" onClick={onClose}><X size={18} /></button>
        </div>
        {err && <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-destructive">{err}</div>}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="font-medium">Campaign Name</span>
            <input className="tk-input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. PK Jazz OTP Morning Probe" />
          </label>
          <label className="space-y-1">
            <span className="font-medium">Environment Mode</span>
            <select className="tk-input w-full" value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="sandbox">Sandbox (Runs immediately)</option>
              <option value="production">Production (Four-eyes approval if enabled)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-medium">Channel</span>
            <select
              className="tk-input w-full"
              value={channel}
              onChange={(e) => {
                const next = e.target.value;
                setChannel(next);
                const defProf = channels.find((c: any) => c.id === next)?.profiles?.[0] || "message";
                setProfile(defProf);
                setSource("company");
              }}
            >
              {(channels.length ? channels : [{ id: "sms", label: "SMS" }, { id: "voice", label: "Voice / SIP" }, { id: "whatsapp", label: "WhatsApp" }, { id: "telegram", label: "Telegram" }, { id: "viber", label: "Viber" }, { id: "rcs", label: "RCS" }, { id: "api", label: "IP / API" }]).map((c: any) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-medium">Test Profile</span>
            <select className="tk-input w-full" value={profile} onChange={(e) => setProfile(e.target.value)}>
              {profiles.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="font-medium">Send Using (Company Gateway / Vault Connection / SIM Node)</span>
          <select className="tk-input w-full" value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="company">Company Default Gateway</option>
            {(sourcesQ.data?.options ?? []).filter((o: any) => o.id !== "company").map((o: any) => (
              <option key={o.id} value={o.id}>{o.label} — {o.detail}</option>
            ))}
          </select>
        </label>

        {channel === "sms" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium">Sender ID Mode</span>
              <select className="tk-input w-full" value={senderMode} onChange={(e) => setSenderMode(e.target.value)}>
                <option value="fixed">Fixed Sender ID</option>
                <option value="rotate">Rotate through Approved Pool</option>
              </select>
            </label>
            {senderMode === "fixed" && (
              <label className="space-y-1">
                <span className="font-medium">Sender ID</span>
                <input className="tk-input w-full font-mono" maxLength={11} value={senderId} onChange={(e) => setSenderId(e.target.value)} />
              </label>
            )}
          </div>
        )}

        {channel === "voice" && profile === "call" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium">Caller ID Pool Mode</span>
              <select className="tk-input w-full" value={callerMode} onChange={(e) => setCallerMode(e.target.value)}>
                <option value="rotate">Rotate Approved Caller IDs</option>
                <option value="fixed">Fixed Approved Caller ID</option>
              </select>
            </label>
            {callerMode === "fixed" && (
              <label className="space-y-1">
                <span className="font-medium">Fixed Caller ID</span>
                <input className="tk-input w-full font-mono" value={callerId} onChange={(e) => setCallerId(e.target.value)} placeholder="+442079460000" />
              </label>
            )}
          </div>
        )}

        {channel === "whatsapp" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="font-medium">Template Name</span>
              <input className="tk-input w-full font-mono" value={templateName} onChange={(e) => setTemplateName(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Language Code</span>
              <input className="tk-input w-full font-mono" value={templateLanguage} onChange={(e) => setTemplateLanguage(e.target.value)} />
            </label>
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-medium">Approved Targets (one per line or comma-separated)</span>
            <button type="button" className="text-primary font-semibold hover:underline" onClick={() => checkScope.mutate()}>
              Verify Test Scope
            </button>
          </div>
          <textarea className="tk-input w-full font-mono" rows={3} value={targetsText} onChange={(e) => setTargetsText(e.target.value)} placeholder="+447700900123" />
          {scopeCheck && (
            <div className="text-[11px] rounded-md border border-border bg-muted/40 px-2.5 py-1.5">
              Scope ({scopeCheck.kind}): <strong>{scopeCheck.approved}</strong> approved ·{" "}
              <strong className={scopeCheck.missing?.length ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"}>
                {scopeCheck.missing?.length ?? 0} unapproved
              </strong>
              {scopeCheck.missing?.length > 0 && ` (${scopeCheck.missing.slice(0, 3).join(", ")})`}
            </div>
          )}
        </div>

        <label className="block space-y-1">
          <span className="font-medium">Message Body (supports {"{ref}"} placeholder)</span>
          <textarea className="tk-input w-full" rows={2} value={text} onChange={(e) => setText(e.target.value)} />
        </label>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="space-y-1">
            <span className="font-medium">Country</span>
            <input className="tk-input w-full" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="PK" />
          </label>
          <label className="space-y-1">
            <span className="font-medium">Operator</span>
            <input className="tk-input w-full" value={operator} onChange={(e) => setOperator(e.target.value)} placeholder="Jazz" />
          </label>
          <label className="space-y-1">
            <span className="font-medium">Repeat (min, 15–1440)</span>
            <input type="number" className="tk-input w-full" value={repeatMinutes} onChange={(e) => setRepeatMinutes(e.target.value)} placeholder="0" />
          </label>
          <label className="space-y-1">
            <span className="font-medium">Max Auto Runs</span>
            <input type="number" className="tk-input w-full" value={maxRuns} onChange={(e) => setMaxRuns(e.target.value)} />
          </label>
        </div>

        <label className="block space-y-1 max-w-xs">
          <span className="font-medium">Schedule Start Time (optional)</span>
          <input type="datetime-local" className="tk-input w-full" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="tk-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? <Loader2 size={14} className="animate-spin" /> : initial ? "Save Revision" : "Create Campaign"}
          </button>
        </div>
      </div>
    </div>
  );
}

function CampaignDetailModal({ id, canExecute, onEdit, onRetry, onClose }: any) {
  const q = useQuery({
    queryKey: ["assurance-campaign-detail", id],
    queryFn: () => apiFetch<any>(`/assurance/campaigns/${id}`),
  });
  const d = q.data;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-xl border border-border bg-card p-6 space-y-4 text-xs shadow-2xl my-8">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold">{d?.name ?? `Campaign #${id}`}</h3>
            {d && (
              <p className="text-muted-foreground">
                {d.channelLabel || d.channel} · {d.profile} · {d.mode} · State: <strong>{d.state}</strong>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {d?.canEdit && !d?.cancelled && (
              <button type="button" className="tk-btn h-8" onClick={() => onEdit(d)}>
                <Edit3 size={13} /> Edit
              </button>
            )}
            <button type="button" onClick={onClose}><X size={18} /></button>
          </div>
        </div>

        {q.isLoading ? (
          <div className="flex items-center gap-2 py-8"><Loader2 size={16} className="animate-spin" /> Loading test runs...</div>
        ) : !d ? (
          <p className="text-destructive">Campaign detail could not be loaded.</p>
        ) : (
          <div className="overflow-x-auto max-h-[60vh]">
            <table className="tk-table w-full text-left">
              <thead>
                <tr>
                  <th>Run #</th>
                  <th>Test ID / Ref</th>
                  <th>Target</th>
                  <th>Sender / Caller</th>
                  <th>Status</th>
                  <th>Latency</th>
                  <th>Detail</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {(d.tests ?? []).map((t: any) => (
                  <tr key={t.id}>
                    <td className="tabular-nums">{t.runNo}</td>
                    <td>
                      <div className="font-mono font-semibold">{t.testId}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">{t.correlationId}</div>
                    </td>
                    <td className="font-mono">{t.target}</td>
                    <td className="font-mono">{t.senderId || t.callerId || "—"}</td>
                    <td>
                      <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${STATUS_CLS[t.status] ?? "bg-muted"}`}>
                        {t.status}
                      </span>
                    </td>
                    <td className="tabular-nums">{t.latencyMs != null ? `${t.latencyMs} ms` : "—"}</td>
                    <td className="max-w-xs break-words text-muted-foreground">{t.detail || "—"}</td>
                    <td className="text-right">
                      {canExecute && t.status === "failed" && (
                        <button type="button" className="tk-btn h-7 px-2" onClick={() => onRetry(t.id)}>
                          <RefreshCw size={11} /> Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {(d.tests ?? []).length === 0 && (
                  <tr><td colSpan={8} className="py-6 text-center text-muted-foreground">No test executions recorded yet. Click Run to execute this campaign.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   TAB 4: PROVIDERS & VAULT CONNECTIONS
   ============================================================================ */
function ConnectionsTab() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["assurance-connections"],
    queryFn: () => apiFetch<{ connections: any[]; vaultReady: boolean; canAddPersonal: boolean; canAddCompany: boolean; kinds: any[] }>("/assurance/connections?all=1"),
  });

  const [label, setLabel] = useState("");
  const [kind, setKind] = useState("sms_http");
  const [ownerType, setOwnerType] = useState<"user" | "company">("company");
  const [apiUrl, setApiUrl] = useState("https://api.example.com/sms/send");
  const [senderId, setSenderId] = useState("DigiTouch");
  const [accountSid, setAccountSid] = useState("");
  const [token, setToken] = useState("");
  const [bodyTemplate, setBodyTemplate] = useState('{"to":"{to}","from":"{from}","text":"{text}","ref":"{ref}"}');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [secretReveal, setSecretReveal] = useState<{ token: string; path?: string; note?: string } | null>(null);

  const refresh = () => qc.invalidateQueries({ queryKey: ["assurance-connections"] });

  const add = useMutation({
    mutationFn: () =>
      apiFetch<any>("/assurance/connections", {
        method: "POST",
        body: JSON.stringify({ label, kind, ownerType, apiUrl, senderId, accountSid, token, bodyTemplate }),
      }),
    onSuccess: (res) => {
      setLabel("");
      setToken("");
      setAccountSid("");
      setMsg({ ok: true, text: "Encrypted connection saved to vault." });
      if (res?.webhookToken) setSecretReveal({ token: res.webhookToken, note: res.webhookNote });
      refresh();
    },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  });

  const action = useMutation({
    mutationFn: ({ id, verb }: { id: number; verb: string }) =>
      apiFetch<any>(`/assurance/connections/${id}/${verb}`, { method: "POST", body: "{}" }),
    onSuccess: (res, vars) => {
      if (vars.verb === "rotate-webhook" && res?.webhookToken) {
        setSecretReveal({ token: res.webhookToken, path: res.webhookPath, note: "Webhook token rotated. Update your carrier header x-webhook-token." });
      }
      setMsg({ ok: true, text: res?.detail ? `${vars.verb}: ${res.detail}` : `Connection ${vars.verb} completed.` });
      refresh();
    },
    onError: (e: Error) => setMsg({ ok: false, text: e.message }),
  });

  if (q.isLoading) return <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Loading vault...</div>;

  const conns = q.data?.connections ?? [];
  const vaultReady = Boolean(q.data?.vaultReady);
  const canCreate = Boolean(q.data?.canAddPersonal || q.data?.canAddCompany);

  return (
    <div className="space-y-5 text-xs">
      <div className={`rounded-xl border px-4 py-3 flex items-center justify-between ${vaultReady ? "border-emerald-500/30 bg-emerald-500/10" : "border-amber-500/30 bg-amber-500/10"}`}>
        <div>
          <strong className="text-foreground">AES-256-GCM Provider Vault: {vaultReady ? "Active & Sealed" : "Awaiting ASSURANCE_VAULT_KEY"}</strong>
          <p className="text-muted-foreground">Tokens are encrypted server-side using HKDF-derived AES-256-GCM and never returned to the browser.</p>
        </div>
        <KeyRound size={18} className="text-primary shrink-0" />
      </div>

      {msg && (
        <div className={`rounded-xl border px-4 py-2.5 font-medium ${msg.ok ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-destructive/30 bg-destructive/10 text-destructive"}`}>
          {msg.text}
        </div>
      )}

      {secretReveal && (
        <div className="rounded-xl border border-primary/40 bg-primary/5 p-4 space-y-2">
          <div className="flex items-center justify-between font-semibold">
            <span>One-Time Webhook Secret Token</span>
            <button type="button" onClick={() => setSecretReveal(null)}><X size={14} /></button>
          </div>
          <p className="font-mono break-all bg-card border border-border rounded-lg p-2">{secretReveal.token}</p>
          {secretReveal.path && <p className="font-mono text-[11px]">Callback path: {secretReveal.path}</p>}
          {secretReveal.note && <p className="text-muted-foreground">{secretReveal.note}</p>}
        </div>
      )}

      {canCreate && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Add Provider Connection</h3>
            {kind === "sms_http" && (
              <div className="flex flex-wrap gap-1">
                {HTTP_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="tk-btn h-7 px-2 text-[11px]"
                    onClick={() => { setApiUrl(p.url); setBodyTemplate(p.body); }}
                  >
                    {p.label} Preset
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="space-y-1">
              <span className="font-medium">Provider Label</span>
              <input className="tk-input w-full" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Twilio US Production" />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Provider Type</span>
              <select className="tk-input w-full" value={kind} onChange={(e) => setKind(e.target.value)}>
                {(q.data?.kinds ?? []).map((k: any) => (
                  <option key={k.id} value={k.id}>{k.label}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="font-medium">Ownership Scope</span>
              <select className="tk-input w-full" value={ownerType} onChange={(e) => setOwnerType(e.target.value as any)}>
                {q.data?.canAddCompany && <option value="company">Company-wide Gateway</option>}
                {q.data?.canAddPersonal && <option value="user">Personal (Only Me)</option>}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {kind === "voice_twilio" ? (
              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium">Twilio Account SID (AC...)</span>
                <input className="tk-input w-full font-mono" value={accountSid} onChange={(e) => setAccountSid(e.target.value)} placeholder="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" />
              </label>
            ) : (
              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium">HTTPS Endpoint URL</span>
                <input className="tk-input w-full font-mono" value={apiUrl} onChange={(e) => setApiUrl(e.target.value)} />
              </label>
            )}
            <label className="space-y-1">
              <span className="font-medium">API / Auth Token</span>
              <input type="password" className="tk-input w-full font-mono" value={token} onChange={(e) => setToken(e.target.value)} placeholder="••••••••" />
            </label>
          </div>

          {kind !== "voice_twilio" && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="font-medium">Default Sender ID</span>
                <input className="tk-input w-full font-mono" maxLength={11} value={senderId} onChange={(e) => setSenderId(e.target.value)} />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-medium">JSON Body Template</span>
                <input className="tk-input w-full font-mono" value={bodyTemplate} onChange={(e) => setBodyTemplate(e.target.value)} />
              </label>
            </div>
          )}

          <button type="button" className="tk-btn tk-btn-primary" disabled={!vaultReady || add.isPending || !label.trim() || !token.trim()} onClick={() => add.mutate()}>
            {add.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Save Encrypted Connection
          </button>
        </div>
      )}

      <div className="rounded-xl border border-border bg-card p-5 space-y-3 overflow-x-auto">
        <h4 className="text-sm font-semibold">Saved Vault Providers ({conns.length})</h4>
        {conns.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground">No vault connections configured yet.</p>
        ) : (
          <table className="tk-table w-full text-left">
            <thead>
              <tr>
                <th>Label</th>
                <th>Type</th>
                <th>Scope</th>
                <th>Endpoint / SID</th>
                <th>Status</th>
                <th>Webhook Path</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {conns.map((c: any) => (
                <tr key={c.id}>
                  <td>
                    <div className="font-semibold">{c.label}</div>
                    <div className="font-mono text-[10px] text-muted-foreground">{c.tokenHint}</div>
                  </td>
                  <td className="uppercase">{c.kind}</td>
                  <td>{c.ownerType === "company" ? "Company" : c.ownerName}</td>
                  <td className="font-mono text-[11px] max-w-xs truncate">{c.accountSid || c.apiUrl}</td>
                  <td>
                    <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold ${STATUS_CLS[c.status] ?? "bg-muted"}`}>
                      {c.enabled ? c.status : "disabled"}
                    </span>
                  </td>
                  <td className="font-mono text-[10px] text-muted-foreground">{c.webhookPath}</td>
                  <td className="text-right space-x-1 whitespace-nowrap">
                    {c.canEdit && (
                      <>
                        <button type="button" className="tk-btn h-7 px-2" onClick={() => action.mutate({ id: c.id, verb: "test" })}>Test</button>
                        <button type="button" className="tk-btn h-7 px-2" onClick={() => action.mutate({ id: c.id, verb: c.enabled ? "disable" : "enable" })}>
                          {c.enabled ? "Disable" : "Enable"}
                        </button>
                        <button type="button" className="tk-btn h-7 px-2" onClick={() => action.mutate({ id: c.id, verb: "rotate-webhook" })}>
                          Rotate Hook
                        </button>
                        <button type="button" className="tk-btn h-7 px-2 text-destructive" onClick={() => action.mutate({ id: c.id, verb: "delete" })}>
                          <Trash2 size={11} />
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   TAB 5: ANDROID SIM TEST NODES
   ============================================================================ */
function NodesTab() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["assurance-nodes"],
    queryFn: () => apiFetch<{ canManage: boolean; canSeeEvidence: boolean; nodes: any[] }>("/assurance/nodes"),
    refetchInterval: 15_000,
  });

  const [name, setName] = useState("");
  const [country, setCountry] = useState("PK");
  const [operator, setOperator] = useState("Jazz");
  const [msisdn, setMsisdn] = useState("");
  const [enrollInfo, setEnrollInfo] = useState<{ code: string; expiresAt: string } | null>(null);
  const [evidenceFor, setEvidenceFor] = useState<number | null>(null);
  const [err, setErr] = useState("");

  const evidenceQ = useQuery({
    queryKey: ["assurance-node-evidence", evidenceFor],
    enabled: Boolean(evidenceFor),
    queryFn: () => apiFetch<{ events: any[] }>(`/assurance/nodes/${evidenceFor}/evidence`),
  });

  const createNode = useMutation({
    mutationFn: () =>
      apiFetch<{ id: number; enrollmentCode: string; expiresAt: string }>("/assurance/nodes", {
        method: "POST",
        body: JSON.stringify({
          name,
          country,
          operator,
          heartbeatSeconds: 60,
          sims: [{ slot: 1, msisdn, operator }],
        }),
      }),
    onSuccess: (res) => {
      setName("");
      setMsisdn("");
      setErr("");
      setEnrollInfo({ code: res.enrollmentCode, expiresAt: res.expiresAt });
      qc.invalidateQueries({ queryKey: ["assurance-nodes"] });
    },
    onError: (e: Error) => setErr(e.message),
  });

  const nodeAct = useMutation({
    mutationFn: ({ id, verb }: { id: number; verb: string }) =>
      apiFetch<any>(`/assurance/nodes/${id}/${verb}`, { method: "POST", body: "{}" }),
    onSuccess: (res, vars) => {
      if (vars.verb === "code" && res?.enrollmentCode) {
        setEnrollInfo({ code: res.enrollmentCode, expiresAt: res.expiresAt });
      }
      qc.invalidateQueries({ queryKey: ["assurance-nodes"] });
    },
    onError: (e: Error) => setErr(e.message),
  });

  if (q.isLoading) return <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Loading SIM nodes...</div>;

  const nodes = q.data?.nodes ?? [];
  const canManage = Boolean(q.data?.canManage);

  return (
    <div className="space-y-5 text-xs">
      {err && <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2 text-destructive">{err}</div>}

      {enrollInfo && (
        <div className="rounded-xl border border-primary/40 bg-primary/5 p-4 space-y-1.5">
          <div className="flex items-center justify-between font-semibold">
            <span>One-Time Device Enrollment Code (expires {new Date(enrollInfo.expiresAt).toLocaleTimeString()})</span>
            <button type="button" onClick={() => setEnrollInfo(null)}><X size={14} /></button>
          </div>
          <p className="font-mono text-base font-bold tracking-wider">{enrollInfo.code}</p>
          <p className="text-muted-foreground">Enter this code in the Android SIM Test Node agent within 15 minutes to exchange its Ed25519 key.</p>
        </div>
      )}

      {canManage && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-3">
          <h3 className="text-sm font-semibold">Register Android SIM Test Node</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <label className="space-y-1">
              <span className="font-medium">Node Name</span>
              <input className="tk-input w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Lahore-SIM-01" />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Country Code</span>
              <input className="tk-input w-full font-mono" value={country} onChange={(e) => setCountry(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="font-medium">Operator</span>
              <input className="tk-input w-full" value={operator} onChange={(e) => setOperator(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className="font-medium">SIM MSISDN (Slot 1)</span>
              <input className="tk-input w-full font-mono" value={msisdn} onChange={(e) => setMsisdn(e.target.value)} placeholder="+923001234567" />
            </label>
          </div>
          <button type="button" className="tk-btn tk-btn-primary" disabled={!name.trim() || !msisdn.trim() || createNode.isPending} onClick={() => createNode.mutate()}>
            {createNode.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Register Node &amp; Issue Code
          </button>
        </div>
      )}

      <div className="rounded-xl border border-border bg-card p-5 overflow-x-auto space-y-3">
        <h4 className="text-sm font-semibold">Registered Nodes ({nodes.length})</h4>
        {nodes.length === 0 ? (
          <p className="py-6 text-center text-muted-foreground">No SIM test nodes registered yet.</p>
        ) : (
          <table className="tk-table w-full text-left">
            <thead>
              <tr>
                <th>Node</th>
                <th>Carrier / Country</th>
                <th>SIMs</th>
                <th>Presence</th>
                <th>Telemetry</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {nodes.map((n: any) => (
                <tr key={n.id}>
                  <td>
                    <div className="font-semibold">{n.name}</div>
                    <div className="text-[10px] text-muted-foreground">{n.device || (n.enrolled ? "Enrolled" : "Pending code")}</div>
                  </td>
                  <td>{n.operator} ({n.country})</td>
                  <td className="font-mono text-[11px]">{(n.sims ?? []).map((s: any) => s.msisdn).join(", ")}</td>
                  <td>
                    <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize ${n.presence === "online" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>
                      {n.presence}
                    </span>
                  </td>
                  <td className="tabular-nums text-[11px] text-muted-foreground">
                    {n.battery != null ? `${n.battery}%` : "—"} · {n.signalDbm != null ? `${n.signalDbm} dBm` : "—"}
                  </td>
                  <td className="text-right space-x-1 whitespace-nowrap">
                    {q.data?.canSeeEvidence && (
                      <button type="button" className="tk-btn h-7 px-2" onClick={() => setEvidenceFor(n.id)}>Evidence</button>
                    )}
                    {canManage && (
                      <>
                        <button type="button" className="tk-btn h-7 px-2" onClick={() => nodeAct.mutate({ id: n.id, verb: "code" })}>New Code</button>
                        <button type="button" className="tk-btn h-7 px-2" onClick={() => nodeAct.mutate({ id: n.id, verb: n.enabled ? "disable" : "enable" })}>
                          {n.enabled ? "Disable" : "Enable"}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {evidenceFor && (
        <div className="rounded-xl border border-border bg-card p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-semibold">Recent Evidence for Node #{evidenceFor}</h4>
            <button type="button" onClick={() => setEvidenceFor(null)}><X size={14} /></button>
          </div>
          {(evidenceQ.data?.events ?? []).length === 0 ? (
            <p className="text-muted-foreground">No SIM receipts or delivery events logged yet.</p>
          ) : (
            <div className="space-y-1.5">
              {(evidenceQ.data?.events ?? []).map((ev: any) => (
                <div key={ev.id} className="flex items-center justify-between border-b border-border py-1 text-[11px]">
                  <span className="font-mono">{ev.kind} · {ev.correlationId || ev.taskId} · from {ev.from}</span>
                  <span className="text-muted-foreground">{ev.snippet || ev.error || (ev.ok ? "OK" : "")}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   TAB 6: INTEGRATIONS & ROLE GRANTS
   ============================================================================ */
function IntegrationsGrantsTab({ perms }: { perms: Set<string> }) {
  const qc = useQueryClient();
  const intQ = useQuery({
    queryKey: ["assurance-integrations"],
    queryFn: () => apiFetch<{ adapters: any[]; canConfigure: boolean }>("/assurance/integrations"),
  });
  const grantsQ = useQuery({
    queryKey: ["assurance-grants"],
    enabled: perms.has("users"),
    queryFn: () => apiFetch<{ members: any[]; profiles: any[] }>("/assurance/grants"),
  });

  const [checkMsg, setCheckMsg] = useState<string>("");

  const checkAdapter = useMutation({
    mutationFn: (id: string) => apiFetch<any>(`/assurance/integrations/${id}/check`, { method: "POST", body: "{}" }),
    onSuccess: (r, id) => {
      setCheckMsg(`${id}: ${r.detail} (${r.ms ?? 0} ms)`);
      qc.invalidateQueries({ queryKey: ["assurance-integrations"] });
    },
    onError: (e: Error) => setCheckMsg(e.message),
  });

  const setGrant = useMutation({
    mutationFn: ({ memberId, profile }: { memberId: number; profile: string }) =>
      apiFetch("/assurance/grants", { method: "POST", body: JSON.stringify({ memberId, profile }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["assurance-grants"] }),
  });

  if (intQ.isLoading) return <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Loading integrations...</div>;

  return (
    <div className="space-y-6 text-xs">
      {checkMsg && <div className="rounded-xl border border-border bg-muted/40 px-4 py-2.5 font-medium">{checkMsg}</div>}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {(intQ.data?.adapters ?? []).map((a: any) => (
          <div key={a.id} className="rounded-xl border border-border bg-card p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm">{a.label}</strong>
                <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${STATUS_CLS[a.state] ?? "bg-muted text-muted-foreground"}`}>
                  {a.stateLabel}
                </span>
              </div>
              <p className="text-muted-foreground leading-relaxed">{a.how}</p>
              {a.env?.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {a.env.map((e: any) => (
                    <span key={e.name} className={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${e.set ? "border-emerald-500/40 text-emerald-700 dark:text-emerald-300" : "border-border text-muted-foreground"}`}>
                      {e.name}: {e.set ? "SET" : "UNSET"}
                    </span>
                  ))}
                </div>
              )}
            </div>
            {a.live && intQ.data?.canConfigure && (
              <button type="button" className="tk-btn h-8 w-full justify-center" disabled={checkAdapter.isPending} onClick={() => checkAdapter.mutate(a.id)}>
                <Activity size={13} /> Run Live Check
              </button>
            )}
          </div>
        ))}
      </div>

      {perms.has("users") && (
        <div className="rounded-xl border border-border bg-card p-5 space-y-3 overflow-x-auto">
          <h3 className="text-sm font-semibold flex items-center gap-2"><Users size={15} className="text-primary" /> Elevated Assurance Profile Grants</h3>
          <p className="text-muted-foreground">Grant NOC Supervisor or Security / Fraud Analyst permissions to NOC team members.</p>
          <table className="tk-table w-full text-left">
            <thead>
              <tr>
                <th>Member</th>
                <th>Email</th>
                <th>Assigned Assurance Profile</th>
              </tr>
            </thead>
            <tbody>
              {(grantsQ.data?.members ?? []).map((m: any) => (
                <tr key={m.id}>
                  <td className="font-semibold">{m.name}</td>
                  <td className="text-muted-foreground">{m.email}</td>
                  <td>
                    <select
                      className="tk-input h-8"
                      value={m.granted || ""}
                      onChange={(e) => setGrant.mutate({ memberId: m.id, profile: e.target.value })}
                    >
                      <option value="">Default (by NOC level)</option>
                      {(grantsQ.data?.profiles ?? []).map((p: any) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   TAB 7: POLICY SETTINGS
   ============================================================================ */
function SettingsTab() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["assurance-settings"],
    queryFn: () => apiFetch<{ settings: any; canEdit: boolean }>("/assurance/settings"),
  });

  const [draft, setDraft] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const current = draft ?? q.data?.settings ?? {};
  const canEdit = Boolean(q.data?.canEdit);

  const save = useMutation({
    mutationFn: () => apiFetch("/assurance/settings", { method: "POST", body: JSON.stringify(current) }),
    onSuccess: () => { setMsg("Policy settings saved."); setDraft(null); qc.invalidateQueries({ queryKey: ["assurance-settings"] }); },
    onError: (e: Error) => setMsg(e.message),
  });

  if (q.isLoading) return <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Loading settings...</div>;

  return (
    <div className="rounded-xl border border-border bg-card p-5 max-w-2xl space-y-4 text-xs">
      <h3 className="text-sm font-semibold">Assurance Campaign Policy Settings</h3>
      {msg && <p className="text-primary font-medium">{msg}</p>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="font-medium">Audit Retention (Days)</span>
          <input type="number" disabled={!canEdit} className="tk-input w-full" value={current.retentionDays ?? 365} onChange={(e) => setDraft({ ...current, retentionDays: Number(e.target.value) })} />
        </label>
        <label className="space-y-1">
          <span className="font-medium">Max Submission Retries (0–5)</span>
          <input type="number" disabled={!canEdit} className="tk-input w-full" value={current.maxRetries ?? 2} onChange={(e) => setDraft({ ...current, maxRetries: Number(e.target.value) })} />
        </label>
        <label className="space-y-1">
          <span className="font-medium">Retry Delay (Minutes)</span>
          <input type="number" disabled={!canEdit} className="tk-input w-full" value={current.retryDelayMinutes ?? 10} onChange={(e) => setDraft({ ...current, retryDelayMinutes: Number(e.target.value) })} />
        </label>
        <label className="space-y-1">
          <span className="font-medium">Delayed Mark After (Seconds)</span>
          <input type="number" disabled={!canEdit} className="tk-input w-full" value={current.delayedAfterSeconds ?? 60} onChange={(e) => setDraft({ ...current, delayedAfterSeconds: Number(e.target.value) })} />
        </label>
        <label className="space-y-1">
          <span className="font-medium">Max Bulk Targets Per Campaign</span>
          <input type="number" disabled={!canEdit} className="tk-input w-full" value={current.maxBulk ?? 50} onChange={(e) => setDraft({ ...current, maxBulk: Number(e.target.value) })} />
        </label>
        <label className="space-y-1">
          <span className="font-medium">Receipt Timeout (Minutes)</span>
          <input type="number" disabled={!canEdit} className="tk-input w-full" value={current.timeoutMinutes ?? 15} onChange={(e) => setDraft({ ...current, timeoutMinutes: Number(e.target.value) })} />
        </label>
      </div>
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" disabled={!canEdit} checked={Boolean(current.productionNeedsApproval)} onChange={(e) => setDraft({ ...current, productionNeedsApproval: e.target.checked })} />
        <span>Require four-eyes manager approval before running Production campaigns</span>
      </label>
      {canEdit && (
        <button type="button" className="tk-btn tk-btn-primary" disabled={save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? <Loader2 size={14} className="animate-spin" /> : "Save Settings"}
        </button>
      )}
    </div>
  );
}

/* ============================================================================
   TAB 8: HASH-CHAIN AUDIT TRAIL
   ============================================================================ */
function AuditTab() {
  const q = useQuery({
    queryKey: ["assurance-audit"],
    queryFn: () => apiFetch<{ entries: any[]; verify: { ok: boolean; checked: number; brokenAt?: number } }>("/assurance/audit"),
  });

  if (q.isLoading) return <div className="flex items-center gap-2 p-6 text-xs text-muted-foreground"><Loader2 size={16} className="animate-spin" /> Loading audit ledger...</div>;
  if (q.error) return <div className="rounded-xl border border-border bg-card p-6 text-xs text-muted-foreground">Audit ledger requires L2 / Investigator or Configure permissions.</div>;

  const entries = q.data?.entries ?? [];
  const verify = q.data?.verify ?? { ok: true, checked: 0 };

  return (
    <div className="space-y-4 text-xs">
      <div className={`rounded-xl border px-4 py-3 flex items-center justify-between ${verify.ok ? "border-emerald-500/30 bg-emerald-500/10" : "border-destructive/30 bg-destructive/10"}`}>
        <div>
          <strong>Hash-Chain Integrity: {verify.ok ? "Verified Intact" : `Broken at seq ${verify.brokenAt}`}</strong>
          <p className="text-muted-foreground tabular-nums">{verify.checked} append-only entries cryptographically verified.</p>
        </div>
        <ShieldCheck size={18} className="text-primary" />
      </div>

      <div className="rounded-xl border border-border bg-card overflow-x-auto">
        <table className="tk-table w-full text-left">
          <thead>
            <tr>
              <th>Seq</th>
              <th>Time</th>
              <th>Actor</th>
              <th>Action</th>
              <th>Detail</th>
              <th>Hash</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e: any) => (
              <tr key={e.seq}>
                <td className="tabular-nums font-mono">{e.seq}</td>
                <td className="tabular-nums whitespace-nowrap text-muted-foreground">{e.at ? new Date(e.at).toLocaleString() : "—"}</td>
                <td className="font-medium">{e.by}</td>
                <td className="font-mono text-primary">{e.action}</td>
                <td className="font-mono text-[11px] max-w-md truncate">{JSON.stringify(e.detail ?? {})}</td>
                <td className="font-mono text-[10px] text-muted-foreground">{String(e.hash ?? "").slice(0, 12)}…</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
