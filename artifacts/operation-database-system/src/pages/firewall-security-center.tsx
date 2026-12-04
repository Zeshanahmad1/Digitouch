import React, { useState, useEffect, useCallback } from "react";
import {
  ShieldAlert,
  ShieldCheck,
  Lock,
  Ban,
  RefreshCw,
  Plus,
  Trash2,
  Sliders,
  Search,
  Terminal,
  Activity,
  Layers,
  Radio,
  Shield,
  Users,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api-fetch";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";

interface FirewallConfig {
  id: number;
  globalLockdown: boolean;
  lockdownMessage: string;
  strictnessLevel: "low" | "medium" | "high" | "paranoid";
  rateLimitRpm: number;
  burstLimit: number;
  sqliProtection: boolean;
  xssProtection: boolean;
  geoBlockEnabled: boolean;
  blockedCountries: string[];
}

interface ThreatLog {
  id?: number;
  ip: string;
  country: string;
  method: string;
  path: string;
  tenantId?: number | null;
  tenantSlug?: string;
  threatType: string;
  blockedReason: string;
  severity: "info" | "warning" | "high" | "critical";
  userAgent: string;
  payloadSnippet?: string;
  actionTaken: string;
  createdAt: string;
}

interface BannedIpRule {
  id: number;
  ipOrCidr: string;
  ruleType: "ban" | "allow";
  reason: string;
  threatCount: number;
  expiresAt: string | null;
  createdByEmail: string;
  active: boolean;
  createdAt: string;
}

interface FirewallPolicyRule {
  id: number;
  name: string;
  sourceZone: string;
  destZone: string;
  sourceIp: string;
  destIp: string;
  servicePort: string;
  action: "allow" | "deny" | "drop" | "quarantine" | "inspect";
  description: string;
  hitCount: number;
  active: boolean;
  createdAt: string;
}

interface ActiveSessionInfo {
  ip: string;
  country: string;
  lastMethod: string;
  lastPath: string;
  tenantSlug: string;
  userAgent: string;
  lastStatus: number;
  requestCount: number;
  blockedCount: number;
  firstSeenAt: string;
  lastSeenAt: string;
}

export default function FirewallSecurityCenter() {
  const { toast } = useToast();
  const [config, setConfig] = useState<FirewallConfig | null>(null);
  const [threatLogs, setThreatLogs] = useState<ThreatLog[]>([]);
  const [bannedIps, setBannedIps] = useState<BannedIpRule[]>([]);
  const [policies, setPolicies] = useState<FirewallPolicyRule[]>([]);
  const [sessions, setSessions] = useState<ActiveSessionInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [streamConnected, setStreamConnected] = useState(false);

  // Filters
  const [threatFilter, setThreatFilter] = useState("all");
  const [searchIp, setSearchIp] = useState("");

  // Lockdown Modal
  const [lockdownModalOpen, setLockdownModalOpen] = useState(false);
  const [lockdownMessageInput, setLockdownMessageInput] = useState("");
  const [submittingLockdown, setSubmittingLockdown] = useState(false);

  // IP Rule Modal
  const [addIpModalOpen, setAddIpModalOpen] = useState(false);
  const [newIpOrCidr, setNewIpOrCidr] = useState("");
  const [newRuleType, setNewRuleType] = useState<"ban" | "allow">("ban");
  const [newReason, setNewReason] = useState("");
  const [newDurationHours, setNewDurationHours] = useState(24);
  const [submittingIpRule, setSubmittingIpRule] = useState(false);

  // Enterprise Policy Modal
  const [addPolicyModalOpen, setAddPolicyModalOpen] = useState(false);
  const [policyName, setPolicyName] = useState("");
  const [policySourceZone, setPolicySourceZone] = useState("untrust");
  const [policyDestZone, setPolicyDestZone] = useState("trust");
  const [policySourceIp, setPolicySourceIp] = useState("any");
  const [policyDestIp, setPolicyDestIp] = useState("any");
  const [policyServicePort, setPolicyServicePort] = useState("any");
  const [policyAction, setPolicyAction] = useState<FirewallPolicyRule["action"]>("deny");
  const [policyDescription, setPolicyDescription] = useState("");
  const [submittingPolicy, setSubmittingPolicy] = useState(false);

  // WAF Probe Simulator state
  const [probeType, setProbeType] = useState<"sqli" | "xss" | "rate_limit">("sqli");
  const [probePayload, setProbePayload] = useState("1' OR '1'='1");
  const [probeRunning, setProbeRunning] = useState(false);
  const [probeResult, setProbeResult] = useState<any>(null);

  // Country tag state
  const [newCountryCode, setNewCountryCode] = useState("");

  const fetchData = useCallback(async () => {
    try {
      setRefreshing(true);
      const [cRes, lRes, bRes, pRes, sRes] = await Promise.all([
        apiFetch<FirewallConfig>("/infra/security/config"),
        apiFetch<ThreatLog[]>(
          `/infra/security/threat-logs?limit=80${threatFilter !== "all" ? `&threatType=${encodeURIComponent(threatFilter)}` : ""}`,
        ),
        apiFetch<BannedIpRule[]>("/infra/security/banned-ips"),
        apiFetch<FirewallPolicyRule[]>("/infra/security/policies").catch(() => []),
        apiFetch<ActiveSessionInfo[]>("/infra/security/sessions").catch(() => []),
      ]);
      setConfig(cRes);
      setThreatLogs(Array.isArray(lRes) ? lRes : []);
      setBannedIps(Array.isArray(bRes) ? bRes : []);
      setPolicies(Array.isArray(pRes) ? pRes : []);
      setSessions(Array.isArray(sRes) ? sRes : []);
    } catch {
      toast({
        title: "Firewall Telemetry Sync Failed",
        description: "Could not fetch active firewall policies, sessions, or threat logs.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [threatFilter, toast]);

  useEffect(() => {
    void fetchData();
    const interval = setInterval(() => void fetchData(), 6000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // Live SSE feed from /api/infra/stream
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    try {
      source = new EventSource(apiUrl("/infra/stream"), { withCredentials: true });
      source.addEventListener("ready", () => setStreamConnected(true));
      source.addEventListener("threat", () => {
        void fetchData();
      });
      source.addEventListener("policy", () => {
        void fetchData();
      });
      source.addEventListener("ip-rule", () => {
        void fetchData();
      });
      source.addEventListener("config", () => {
        void fetchData();
      });
      source.onerror = () => setStreamConnected(false);
    } catch {
      setStreamConnected(false);
    }
    return () => {
      source?.close();
    };
  }, [fetchData]);

  const handleToggleGlobalLockdown = async () => {
    if (!config) return;
    const nextLockdown = !config.globalLockdown;
    setSubmittingLockdown(true);
    try {
      await apiFetch("/infra/security/global-lockdown", {
        method: "POST",
        body: JSON.stringify({
          enable: nextLockdown,
          message: lockdownMessageInput || undefined,
        }),
      });
      toast({
        title: nextLockdown ? "EMERGENCY SERVER LOCKDOWN ENGAGED" : "Emergency Lockdown Released",
        description: nextLockdown
          ? "All public and customer traffic is blocked. Cloud Admin console remains open."
          : "Normal production traffic flow has been restored.",
        variant: nextLockdown ? "destructive" : "default",
      });
      setLockdownModalOpen(false);
      void fetchData();
    } catch (err: any) {
      toast({
        title: "Action Failed",
        description: err.message || "Failed to update lockdown state.",
        variant: "destructive",
      });
    } finally {
      setSubmittingLockdown(false);
    }
  };

  const handleUpdateConfig = async (patch: Partial<FirewallConfig>) => {
    if (!config) return;
    try {
      const updated = await apiFetch<FirewallConfig>("/infra/security/config", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      setConfig(updated);
      toast({
        title: "WAF Rule Updated",
        description: "Firewall protection rule changed and enforced immediately.",
      });
    } catch {
      toast({
        title: "Update Failed",
        description: "Could not apply firewall configuration.",
        variant: "destructive",
      });
    }
  };

  const handleAddIpRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newIpOrCidr.trim()) return;
    setSubmittingIpRule(true);
    try {
      await apiFetch("/infra/security/banned-ips", {
        method: "POST",
        body: JSON.stringify({
          ipOrCidr: newIpOrCidr.trim(),
          ruleType: newRuleType,
          reason: newReason.trim() || undefined,
          expiresInHours: newDurationHours > 0 ? newDurationHours : undefined,
        }),
      });
      toast({
        title: newRuleType === "ban" ? "IP Address Blocked" : "IP Address Whitelisted",
        description: `${newIpOrCidr} rule is now active in edge cache.`,
      });
      setAddIpModalOpen(false);
      setNewIpOrCidr("");
      setNewReason("");
      void fetchData();
    } catch (err: any) {
      toast({
        title: "Failed to Add Rule",
        description: err.message || "Could not add IP rule.",
        variant: "destructive",
      });
    } finally {
      setSubmittingIpRule(false);
    }
  };

  const handleQuickBanIp = async (ip: string, reasonLabel: string, quarantine = false) => {
    try {
      await apiFetch("/infra/security/banned-ips", {
        method: "POST",
        body: JSON.stringify({
          ipOrCidr: ip,
          ruleType: "ban",
          reason: quarantine
            ? `Quarantined via Active Sessions NOC (${reasonLabel})`
            : `Blocked via Threat Monitor (${reasonLabel})`,
          expiresInHours: quarantine ? 24 : 72,
        }),
      });
      toast({
        title: quarantine ? "IP Quarantined (24h)" : "Source IP Blocked (72h)",
        description: `${ip} blocked immediately at the WAF edge layer.`,
        variant: "destructive",
      });
      void fetchData();
    } catch {
      toast({
        title: "Block Failed",
        description: "Could not create IP block rule.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteIpRule = async (id: number, ip: string) => {
    try {
      await apiFetch(`/infra/security/banned-ips/${id}`, {
        method: "DELETE",
      });
      toast({
        title: "Rule Removed",
        description: `IP rule for ${ip} deleted.`,
      });
      void fetchData();
    } catch {
      toast({
        title: "Delete Failed",
        description: "Could not delete rule.",
        variant: "destructive",
      });
    }
  };

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!policyName.trim()) return;
    setSubmittingPolicy(true);
    try {
      await apiFetch("/infra/security/policies", {
        method: "POST",
        body: JSON.stringify({
          name: policyName.trim(),
          sourceZone: policySourceZone,
          destZone: policyDestZone,
          sourceIp: policySourceIp.trim() || "any",
          destIp: policyDestIp.trim() || "any",
          servicePort: policyServicePort.trim() || "any",
          action: policyAction,
          description: policyDescription.trim(),
        }),
      });
      toast({
        title: "Security Policy Created",
        description: `Zone policy '${policyName}' is now enforcing traffic.`,
      });
      setAddPolicyModalOpen(false);
      setPolicyName("");
      setPolicyDescription("");
      setPolicySourceIp("any");
      setPolicyDestIp("any");
      setPolicyServicePort("any");
      void fetchData();
    } catch (err: any) {
      toast({
        title: "Policy Creation Failed",
        description: err.message || "Could not create security policy.",
        variant: "destructive",
      });
    } finally {
      setSubmittingPolicy(false);
    }
  };

  const handleTogglePolicy = async (policy: FirewallPolicyRule) => {
    try {
      await apiFetch(`/infra/security/policies/${policy.id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !policy.active }),
      });
      toast({
        title: !policy.active ? "Policy Enabled" : "Policy Disabled",
        description: `${policy.name} is now ${!policy.active ? "ACTIVE" : "PAUSED"}.`,
      });
      void fetchData();
    } catch {
      toast({
        title: "Toggle Failed",
        description: "Could not change policy active status.",
        variant: "destructive",
      });
    }
  };

  const handleDeletePolicy = async (id: number, name: string) => {
    try {
      await apiFetch(`/infra/security/policies/${id}`, {
        method: "DELETE",
      });
      toast({
        title: "Policy Deleted",
        description: `Security policy '${name}' removed.`,
      });
      void fetchData();
    } catch {
      toast({
        title: "Delete Failed",
        description: "Could not delete security policy.",
        variant: "destructive",
      });
    }
  };

  const handleRunProbe = async () => {
    setProbeRunning(true);
    setProbeResult(null);
    try {
      const data = await apiFetch<any>("/infra/security/test-probe", {
        method: "POST",
        body: JSON.stringify({
          probeType,
          testPayload: probePayload,
        }),
      });
      setProbeResult(data);
      if (data.verdict === "BLOCKED_BY_WAF") {
        toast({
          title: "Probe Intercepted & Blocked",
          description: "WAF successfully detected and blocked test threat payload.",
        });
      } else {
        toast({
          title: "Probe Passed WAF",
          description: "Payload did not trigger active detection rules.",
          variant: "destructive",
        });
      }
      void fetchData();
    } catch {
      toast({
        title: "Probe Failed",
        description: "Could not execute security probe.",
        variant: "destructive",
      });
    } finally {
      setProbeRunning(false);
    }
  };

  const handleAddCountry = () => {
    const code = newCountryCode.trim().toUpperCase();
    if (!code || code.length !== 2 || !config) return;
    const current = Array.isArray(config.blockedCountries) ? config.blockedCountries : [];
    if (current.includes(code)) return;
    const nextList = [...current, code];
    void handleUpdateConfig({ blockedCountries: nextList });
    setNewCountryCode("");
  };

  const handleRemoveCountry = (code: string) => {
    if (!config) return;
    const current = Array.isArray(config.blockedCountries) ? config.blockedCountries : [];
    const nextList = current.filter((c) => c !== code);
    void handleUpdateConfig({ blockedCountries: nextList });
  };

  const filteredThreatLogs = threatLogs.filter((log) => {
    if (searchIp && !log.ip.toLowerCase().includes(searchIp.toLowerCase())) {
      return false;
    }
    return true;
  });

  const criticalCount = threatLogs.filter((l) => l.severity === "critical").length;
  const highCount = threatLogs.filter((l) => l.severity === "high").length;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6 lg:p-8 font-sans">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-rose-500/10 border border-rose-500/20 text-rose-400">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold tracking-tight text-white">
                  Firewall & Security Center
                </h1>
                <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 bg-rose-500/10 text-rose-400 border border-rose-500/20">
                  Next-Gen WAF Engine
                </span>
                <span
                  className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 border inline-flex items-center gap-1 ${
                    streamConnected
                      ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                      : "bg-slate-900 text-slate-400 border-slate-700"
                  }`}
                >
                  <Radio className="w-3 h-3" />
                  {streamConnected ? "Live SSE" : "Polling 6s"}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Zone-to-zone security policies, active session inspection, IP blacklisting/quarantine, SQLi/XSS & DDoS rate limiting.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap self-start sm:self-auto">
          <button
            onClick={() => void fetchData()}
            disabled={refreshing || loading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 hover:border-slate-600 text-slate-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-rose-400" : ""}`} />
            Refresh
          </button>
          <button
            onClick={() => setAddPolicyModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
          >
            <Plus className="w-4 h-4" />
            New Security Policy
          </button>
          <button
            onClick={() => setAddIpModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white transition-colors"
          >
            <Ban className="w-3.5 h-3.5 text-rose-400" />
            Add IP Rule
          </button>
        </div>
      </div>

      {/* Live Security KPI Row */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 my-6">
        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
            <span>ZONE POLICIES</span>
            <Shield className="w-3.5 h-3.5 text-indigo-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white mt-1">
            {policies.filter((p) => p.active).length} / {policies.length}
          </div>
          <div className="text-[10px] text-slate-400 font-mono">
            {policies.reduce((sum, p) => sum + (p.hitCount || 0), 0).toLocaleString()} rule hits
          </div>
        </div>

        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
            <span>ACTIVE SESSIONS</span>
            <Users className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white mt-1">
            {sessions.length}
          </div>
          <div className="text-[10px] text-slate-400 font-mono">Live tracked sources</div>
        </div>

        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
            <span>IP RULES (BAN / ALLOW)</span>
            <Ban className="w-3.5 h-3.5 text-rose-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white mt-1">
            {bannedIps.filter((b) => b.ruleType === "ban").length} /{" "}
            {bannedIps.filter((b) => b.ruleType === "allow").length}
          </div>
          <div className="text-[10px] text-slate-400 font-mono">Edge cache enforced</div>
        </div>

        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
            <span>THREAT EVENTS</span>
            <Activity className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white mt-1">
            {threatLogs.length}
          </div>
          <div className="text-[10px] text-rose-400 font-mono">
            {criticalCount} critical • {highCount} high
          </div>
        </div>

        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="text-[11px] font-mono text-slate-400 flex items-center justify-between">
            <span>RATE CEILING</span>
            <Layers className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="text-lg font-bold font-mono text-white mt-1">
            {config?.rateLimitRpm ?? 1000} RPM
          </div>
          <div className="text-[10px] text-slate-400 font-mono">
            Burst: {config?.burstLimit ?? 300} / 5s
          </div>
        </div>
      </div>

      {/* Emergency Server Lockdown Banner */}
      <div
        className={`mb-6 p-4 border transition-colors ${
          config?.globalLockdown
            ? "bg-rose-950/40 border-rose-600/80 shadow-[0_0_30px_rgba(225,29,72,0.2)]"
            : "bg-slate-900/90 border-slate-800"
        }`}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={`p-3 ${
                config?.globalLockdown
                  ? "bg-rose-600 text-white animate-pulse"
                  : "bg-emerald-500/10 border border-emerald-500/20 text-emerald-400"
              }`}
            >
              {config?.globalLockdown ? <Lock className="w-6 h-6" /> : <ShieldCheck className="w-6 h-6" />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold uppercase tracking-wider text-white">
                  {config?.globalLockdown
                    ? "EMERGENCY SERVER LOCKDOWN ACTIVE"
                    : "GLOBAL FIREWALL PROTECTION: NORMAL TRAFFIC ALLOWED"}
                </span>
                <span
                  className={`text-[10px] font-mono uppercase px-2 py-0.5 font-bold ${
                    config?.globalLockdown
                      ? "bg-rose-600 text-white"
                      : "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                  }`}
                >
                  {config?.globalLockdown ? "CRITICAL LOCKDOWN" : "ONLINE & FILTERING"}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {config?.globalLockdown
                  ? config.lockdownMessage
                  : "All incoming HTTP/WebSocket requests are inspected against zone security policies, SQLi, XSS, rate-limit ceilings, and banned IP rules."}
              </p>
            </div>
          </div>

          <button
            onClick={() => {
              setLockdownMessageInput(
                config?.lockdownMessage ||
                  "Server is under emergency lockdown. Cloud Administrators only.",
              );
              setLockdownModalOpen(true);
            }}
            className={`px-4 py-2 text-xs font-bold font-mono tracking-wider transition-colors self-start md:self-auto ${
              config?.globalLockdown
                ? "bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg"
                : "bg-rose-600 hover:bg-rose-500 text-white shadow-lg shadow-rose-900/40"
            }`}
          >
            {config?.globalLockdown ? "RELEASE SERVER LOCKDOWN" : "ENGAGE EMERGENCY LOCKDOWN"}
          </button>
        </div>
      </div>

      {/* Zone-to-Zone Security Policies Engine */}
      <div className="bg-slate-900/80 border border-slate-800 mb-6">
        <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-400" />
              Zone-to-Zone Firewall Security Policies
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Ordered rulebase evaluated against every incoming session. Deny/drop/quarantine actions enforce immediate HTTP 403 interception.
            </p>
          </div>
          <button
            onClick={() => setAddPolicyModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono bg-indigo-600 hover:bg-indigo-500 text-white self-start sm:self-auto"
          >
            <Plus className="w-3.5 h-3.5" /> Add Policy Rule
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/60 border-b border-slate-800 text-slate-400 font-mono uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-2.5 px-4">Policy Name</th>
                <th className="py-2.5 px-4">Zones (Src → Dst)</th>
                <th className="py-2.5 px-4">Source / Dest IP</th>
                <th className="py-2.5 px-4">Service Port</th>
                <th className="py-2.5 px-4">Action</th>
                <th className="py-2.5 px-4">Hits</th>
                <th className="py-2.5 px-4">State</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {policies.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No custom zone security policies configured. Click &quot;Add Policy Rule&quot; to enforce zone filtering.
                  </td>
                </tr>
              ) : (
                policies.map((pol) => (
                  <tr key={pol.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-white">{pol.name}</div>
                      {pol.description ? (
                        <div className="text-[10px] text-slate-400 truncate max-w-[200px]">{pol.description}</div>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300">
                      <span className="text-amber-300">{pol.sourceZone}</span>
                      <span className="mx-1 text-slate-500">→</span>
                      <span className="text-emerald-300">{pol.destZone}</span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300">
                      {pol.sourceIp} → {pol.destIp}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-indigo-300">{pol.servicePort}</td>
                    <td className="py-2.5 px-4">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-mono uppercase font-bold border ${
                          pol.action === "allow"
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : pol.action === "inspect"
                            ? "bg-cyan-500/15 text-cyan-300 border-cyan-500/30"
                            : "bg-rose-500/15 text-rose-400 border-rose-500/30"
                        }`}
                      >
                        {pol.action}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300">{(pol.hitCount ?? 0).toLocaleString()}</td>
                    <td className="py-2.5 px-4">
                      <button
                        type="button"
                        onClick={() => void handleTogglePolicy(pol)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-bold border ${
                          pol.active
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : "bg-slate-800 text-slate-400 border-slate-700"
                        }`}
                      >
                        {pol.active ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" /> ACTIVE
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3 h-3" /> PAUSED
                          </>
                        )}
                      </button>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDeletePolicy(pol.id, pol.name)}
                        title="Delete policy"
                        className="p-1 text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Main Grid: WAF Controls & IP Rule Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        <div className="lg:col-span-2 space-y-6">
          {/* Security Ruleset Switches */}
          <div className="bg-slate-900/80 border border-slate-800 p-5">
            <h2 className="text-sm font-bold text-white flex items-center gap-2 mb-4">
              <Sliders className="w-4 h-4 text-rose-400" />
              Application Firewall Protection Parameters
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-3 bg-slate-950 border border-slate-800">
                <label className="block text-xs font-mono text-slate-300 mb-1.5">
                  Inspection Strictness Level
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {(["low", "medium", "high", "paranoid"] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => void handleUpdateConfig({ strictnessLevel: lvl })}
                      className={`py-1 text-center font-mono text-[11px] uppercase font-semibold transition-colors ${
                        config?.strictnessLevel === lvl
                          ? "bg-rose-600 text-white"
                          : "bg-slate-900 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
                <span className="text-[10px] text-slate-400 mt-1.5 block">
                  Current: {(config?.strictnessLevel ?? "high").toUpperCase()} inspection depth
                </span>
              </div>

              <div className="p-3 bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-mono text-slate-300">
                    DDoS / Sliding-Window Ceiling
                  </label>
                  <span className="text-[11px] font-mono text-rose-400 font-bold">
                    {config?.rateLimitRpm ?? 1000} RPM
                  </span>
                </div>
                <input
                  type="range"
                  min="60"
                  max="3000"
                  step="20"
                  value={config?.rateLimitRpm ?? 1000}
                  onChange={(e) => void handleUpdateConfig({ rateLimitRpm: Number(e.target.value) })}
                  className="w-full accent-rose-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-400 font-mono mt-1">
                  <span>60 RPM (Strict)</span>
                  <span>Burst: {config?.burstLimit ?? 300} / 5s</span>
                  <span>3000 RPM</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-4">
              <div className="p-3 bg-slate-950 border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-xs font-mono font-semibold text-white">SQLi Inspection</div>
                  <div className="text-[10px] text-slate-400">Deep query/body parsing</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleUpdateConfig({ sqliProtection: !config?.sqliProtection })}
                  className={`px-2.5 py-1 text-[11px] font-mono font-bold uppercase transition-colors ${
                    config?.sqliProtection
                      ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {config?.sqliProtection ? "ACTIVE" : "BYPASS"}
                </button>
              </div>

              <div className="p-3 bg-slate-950 border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-xs font-mono font-semibold text-white">XSS Sanitization</div>
                  <div className="text-[10px] text-slate-400">Script injection guard</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleUpdateConfig({ xssProtection: !config?.xssProtection })}
                  className={`px-2.5 py-1 text-[11px] font-mono font-bold uppercase transition-colors ${
                    config?.xssProtection
                      ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {config?.xssProtection ? "ACTIVE" : "BYPASS"}
                </button>
              </div>

              <div className="p-3 bg-slate-950 border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="text-xs font-mono font-semibold text-white">Geo-Blocking</div>
                  <div className="text-[10px] text-slate-400">Origin country filtering</div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleUpdateConfig({ geoBlockEnabled: !config?.geoBlockEnabled })}
                  className={`px-2.5 py-1 text-[11px] font-mono font-bold uppercase transition-colors ${
                    config?.geoBlockEnabled
                      ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {config?.geoBlockEnabled ? "ENABLED" : "OFF"}
                </button>
              </div>
            </div>

            {config?.geoBlockEnabled && (
              <div className="mt-4 p-3 bg-slate-950 border border-slate-800">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-mono text-slate-300">
                    Restricted Country Codes (ISO 3166-1 alpha-2)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      maxLength={2}
                      placeholder="e.g. RU"
                      value={newCountryCode}
                      onChange={(e) => setNewCountryCode(e.target.value.toUpperCase())}
                      className="w-16 bg-slate-900 border border-slate-700 px-2 py-0.5 text-xs font-mono uppercase text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddCountry}
                      className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-xs font-mono text-white"
                    >
                      Add
                    </button>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(config.blockedCountries ?? []).map((c) => (
                    <span
                      key={c}
                      className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-950/60 border border-rose-800/80 text-rose-300 text-xs font-mono"
                    >
                      {c}
                      <button onClick={() => handleRemoveCountry(c)} className="hover:text-white">
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Interactive WAF Diagnostic Probe */}
          <div className="bg-slate-900/80 border border-slate-800 p-5">
            <h2 className="text-sm font-bold text-white flex items-center gap-2 mb-2">
              <Terminal className="w-4 h-4 text-indigo-400" />
              WAF Signature Diagnostic Probe
            </h2>
            <p className="text-xs text-slate-400 mb-4">
              Test malicious signatures against the live WAF engine to confirm detection rules and incident logging.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-1">
                <label className="block text-xs font-mono text-slate-400 mb-1">Probe Type</label>
                <select
                  value={probeType}
                  onChange={(e) => {
                    const t = e.target.value as any;
                    setProbeType(t);
                    if (t === "sqli") setProbePayload("1' OR '1'='1");
                    else if (t === "xss") setProbePayload("<script>alert('xss')</script>");
                    else setProbePayload("500 req/sec burst");
                  }}
                  className="w-full bg-slate-950 border border-slate-700 p-2 text-xs font-mono text-white outline-none"
                >
                  <option value="sqli">SQL Injection</option>
                  <option value="xss">Cross-Site Scripting</option>
                  <option value="rate_limit">DDoS Rate Spike</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-mono text-slate-400 mb-1">Test Payload</label>
                <input
                  type="text"
                  value={probePayload}
                  onChange={(e) => setProbePayload(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>

              <div className="sm:col-span-1 flex items-end">
                <button
                  type="button"
                  onClick={() => void handleRunProbe()}
                  disabled={probeRunning}
                  className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white font-mono text-xs font-bold disabled:opacity-50"
                >
                  {probeRunning ? "Probing..." : "Run Probe"}
                </button>
              </div>
            </div>

            {probeResult && (
              <div className="mt-4 p-3 bg-slate-950 border border-slate-800 text-xs font-mono">
                <div className="flex items-center gap-2 mb-1.5">
                  <span
                    className={`px-2 py-0.5 font-bold ${
                      probeResult.verdict === "BLOCKED_BY_WAF"
                        ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                        : "bg-amber-500/20 text-amber-400 border border-amber-500/40"
                    }`}
                  >
                    {probeResult.verdict}
                  </span>
                  <span className="text-slate-400">Pattern: {probeResult.detectedPattern || "None"}</span>
                </div>
                <p className="text-slate-300">{probeResult.explanation}</p>
              </div>
            )}
          </div>
        </div>

        {/* Column 3: Banned & Whitelisted IP Rules */}
        <div className="bg-slate-900/80 border border-slate-800 p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Ban className="w-4 h-4 text-rose-400" />
                IP Rule Manager ({bannedIps.length})
              </h2>
              <button
                onClick={() => setAddIpModalOpen(true)}
                className="text-xs font-mono text-rose-400 hover:underline flex items-center gap-1"
              >
                <Plus className="w-3 h-3" /> Add Rule
              </button>
            </div>

            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {bannedIps.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 font-mono">
                  No active IP bans or whitelists.
                </div>
              ) : (
                bannedIps.map((rule) => (
                  <div
                    key={rule.id}
                    className="p-2.5 bg-slate-950 border border-slate-800 flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-1.5 font-mono font-bold">
                        <span
                          className={`w-1.5 h-1.5 ${
                            rule.ruleType === "ban" ? "bg-rose-500" : "bg-emerald-400"
                          }`}
                        />
                        <span className="text-white">{rule.ipOrCidr}</span>
                        <span
                          className={`text-[9px] uppercase px-1 py-0.2 ${
                            rule.ruleType === "ban"
                              ? "bg-rose-500/20 text-rose-400"
                              : "bg-emerald-500/20 text-emerald-400"
                          }`}
                        >
                          {rule.ruleType}
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[200px]">
                        {rule.reason}
                      </div>
                    </div>
                    <button
                      onClick={() => void handleDeleteIpRule(rule.id, rule.ipOrCidr)}
                      title="Remove rule"
                      className="p-1 hover:text-rose-400 text-slate-500 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-slate-800 mt-4 text-[11px] text-slate-400 leading-normal">
            Banned IPs receive instant HTTP 403 responses before body parsing or database queries.
          </div>
        </div>
      </div>

      {/* Live Active Sessions Table */}
      <div className="bg-slate-900/80 border border-slate-800 mb-6">
        <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-cyan-400" />
              Active Network Sessions & Instant Quarantine
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Real-time HTTP traffic sources seen in the past 15 minutes with one-click Block or 24h Quarantine controls.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-400">{sessions.length} active IPs</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/60 border-b border-slate-800 text-slate-400 font-mono uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-2.5 px-4">Source IP & Geo</th>
                <th className="py-2.5 px-4">Last Request</th>
                <th className="py-2.5 px-4">Tenant</th>
                <th className="py-2.5 px-4">Requests / Blocked</th>
                <th className="py-2.5 px-4">Last Status</th>
                <th className="py-2.5 px-4">Last Seen</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-500">
                    No active sessions tracked yet.
                  </td>
                </tr>
              ) : (
                sessions.slice(0, 25).map((s) => (
                  <tr key={s.ip} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-4 font-mono font-medium text-white">
                      <span className="text-slate-400 mr-1.5">[{s.country}]</span>
                      {s.ip}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-300 max-w-[200px] truncate">
                      {s.lastMethod} {s.lastPath}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-indigo-300">
                      {s.tenantSlug || "core"}
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      <span className="text-slate-200">{s.requestCount}</span>
                      {s.blockedCount > 0 ? (
                        <span className="ml-1.5 text-rose-400">({s.blockedCount} blocked)</span>
                      ) : null}
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      <span
                        className={`px-1.5 py-0.5 text-[10px] ${
                          s.lastStatus >= 400
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {s.lastStatus}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-400 text-[11px]">
                      {new Date(s.lastSeenAt).toLocaleTimeString()}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleQuickBanIp(s.ip, s.lastPath, true)}
                          className="px-2 py-1 text-[10px] font-mono bg-amber-950/80 hover:bg-amber-900 border border-amber-800 text-amber-300"
                        >
                          Quarantine
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleQuickBanIp(s.ip, s.lastPath, false)}
                          className="px-2 py-1 text-[10px] font-mono bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-300"
                        >
                          Block IP
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Real-Time Live Threat Activity Monitor */}
      <div className="bg-slate-900/80 border border-slate-800">
        <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Activity className="w-4 h-4 text-rose-400" />
              Live WAF Threat Activity Stream & Security Logs
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Persistent database audit log of trapped attacks, policy denials, and rate-limit violations.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-slate-500" />
              <input
                type="text"
                placeholder="Filter IP..."
                value={searchIp}
                onChange={(e) => setSearchIp(e.target.value)}
                className="bg-slate-950 border border-slate-700 pl-8 pr-2.5 py-1 text-xs font-mono text-white outline-none w-32 sm:w-44"
              />
            </div>

            <select
              value={threatFilter}
              onChange={(e) => setThreatFilter(e.target.value)}
              className="bg-slate-950 border border-slate-700 px-2 py-1 text-xs font-mono text-white outline-none"
            >
              <option value="all">All Threats</option>
              <option value="sqli_attempt">SQL Injection</option>
              <option value="xss_attempt">XSS Scripting</option>
              <option value="rate_limit_exceeded">Rate Limit</option>
              <option value="banned_ip">Banned IP</option>
              <option value="geo_blocked">Geo Blocked</option>
              <option value="policy_blocked">Policy Blocked</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/60 border-b border-slate-800 text-slate-400 font-mono uppercase tracking-wider text-[11px]">
              <tr>
                <th className="py-2.5 px-4">Timestamp</th>
                <th className="py-2.5 px-4">Attacker IP & Country</th>
                <th className="py-2.5 px-4">Threat Type</th>
                <th className="py-2.5 px-4">Target Path</th>
                <th className="py-2.5 px-4">Blocked Reason</th>
                <th className="py-2.5 px-4">Severity</th>
                <th className="py-2.5 px-4 text-right">Quick Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredThreatLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No threats detected matching active filters. Cloud Firewall is actively guarding traffic.
                  </td>
                </tr>
              ) : (
                filteredThreatLogs.map((log, idx) => (
                  <tr key={log.id ?? idx} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-slate-400 text-[11px]">
                      {log.createdAt ? new Date(log.createdAt).toLocaleTimeString() : "Just now"}
                    </td>

                    <td className="py-2.5 px-4 font-mono font-medium text-white">
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-400">[{log.country || "ZZ"}]</span>
                        <span>{log.ip}</span>
                      </div>
                    </td>

                    <td className="py-2.5 px-4">
                      <span className="px-2 py-0.5 font-mono text-[10px] uppercase font-bold bg-rose-500/10 text-rose-400 border border-rose-500/20">
                        {log.threatType}
                      </span>
                    </td>

                    <td className="py-2.5 px-4 font-mono text-slate-300 text-[11px] max-w-[160px] truncate">
                      {log.method} {log.path}
                    </td>

                    <td className="py-2.5 px-4 text-slate-300 text-[11px] max-w-[240px] truncate" title={log.blockedReason}>
                      {log.blockedReason}
                    </td>

                    <td className="py-2.5 px-4">
                      <span
                        className={`px-1.5 py-0.5 text-[9px] uppercase font-mono font-bold ${
                          log.severity === "critical"
                            ? "bg-rose-600 text-white"
                            : log.severity === "high"
                            ? "bg-amber-600 text-white"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {log.severity}
                      </span>
                    </td>

                    <td className="py-2.5 px-4 text-right">
                      <button
                        onClick={() => void handleQuickBanIp(log.ip, log.threatType, false)}
                        className="px-2 py-1 text-[10px] font-mono bg-rose-950/80 hover:bg-rose-900 border border-rose-800 text-rose-300 font-semibold transition-colors"
                      >
                        Ban IP
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Emergency Lockdown Confirmation */}
      <Dialog open={lockdownModalOpen} onOpenChange={setLockdownModalOpen}>
        <DialogContent className="bg-slate-900 border border-slate-800 text-slate-100 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-rose-500" />
              {config?.globalLockdown ? "Release Server Lockdown" : "Engage Emergency Server Lockdown"}
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              {config?.globalLockdown
                ? "This will resume normal HTTP and WebSocket traffic across all tenant modules."
                : "This acts as an emergency kill-switch. All non-Cloud-Admin traffic will receive immediate HTTP 423 Locked / 503."}
            </DialogDescription>
          </DialogHeader>

          <div className="py-3">
            <label className="block text-xs font-mono text-slate-300 mb-1">Public Lockdown Message</label>
            <textarea
              rows={3}
              value={lockdownMessageInput}
              onChange={(e) => setLockdownMessageInput(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
            />
          </div>

          <DialogFooter className="pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setLockdownModalOpen(false)}
              className="px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleToggleGlobalLockdown()}
              disabled={submittingLockdown}
              className={`px-4 py-1.5 text-xs font-bold font-mono text-white disabled:opacity-50 ${
                config?.globalLockdown ? "bg-emerald-600 hover:bg-emerald-500" : "bg-rose-600 hover:bg-rose-500"
              }`}
            >
              {submittingLockdown
                ? "Processing..."
                : config?.globalLockdown
                ? "Confirm Release"
                : "Confirm Lockdown"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Add IP Rule */}
      <Dialog open={addIpModalOpen} onOpenChange={setAddIpModalOpen}>
        <DialogContent className="bg-slate-900 border border-slate-800 text-slate-100 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
              <Plus className="w-4 h-4 text-rose-400" />
              Add IP Rule (Ban or Whitelist)
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleAddIpRule} className="space-y-4 py-2">
            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">
                IP Address or CIDR <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. 198.51.100.24 or 203.0.113.0/24"
                value={newIpOrCidr}
                onChange={(e) => setNewIpOrCidr(e.target.value.trim())}
                className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Rule Type</label>
                <select
                  value={newRuleType}
                  onChange={(e) => setNewRuleType(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-700 p-2 text-xs font-mono text-white outline-none"
                >
                  <option value="ban">Ban (Block Traffic)</option>
                  <option value="allow">Allow (Whitelist Bypass)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Duration</label>
                <select
                  value={newDurationHours}
                  onChange={(e) => setNewDurationHours(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 p-2 text-xs font-mono text-white outline-none"
                >
                  <option value={1}>1 Hour</option>
                  <option value={24}>24 Hours</option>
                  <option value={72}>3 Days</option>
                  <option value={168}>7 Days</option>
                  <option value={0}>Permanent</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">Reason / Note</label>
              <input
                type="text"
                placeholder="e.g. Brute force credential stuffing attempt"
                value={newReason}
                onChange={(e) => setNewReason(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <DialogFooter className="pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setAddIpModalOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingIpRule || !newIpOrCidr.trim()}
                className="px-4 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50"
              >
                {submittingIpRule ? "Adding..." : "Add IP Rule"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Create Security Policy */}
      <Dialog open={addPolicyModalOpen} onOpenChange={setAddPolicyModalOpen}>
        <DialogContent className="bg-slate-900 border border-slate-800 text-slate-100 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-indigo-400" />
              Create Zone-to-Zone Security Policy
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              Define real traffic inspection or deny/quarantine rules enforced on incoming requests.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreatePolicy} className="space-y-4 py-2">
            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">
                Policy Name <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Block Untrusted Scanner Subnet"
                value={policyName}
                onChange={(e) => setPolicyName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Source Zone</label>
                <select
                  value={policySourceZone}
                  onChange={(e) => setPolicySourceZone(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 p-2 text-xs font-mono text-white outline-none"
                >
                  <option value="untrust">untrust (External WAN)</option>
                  <option value="dmz">dmz (Edge Proxy)</option>
                  <option value="trust">trust (Internal)</option>
                  <option value="sip-trunk">sip-trunk (Telecom)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Destination Zone</label>
                <select
                  value={policyDestZone}
                  onChange={(e) => setPolicyDestZone(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 p-2 text-xs font-mono text-white outline-none"
                >
                  <option value="trust">trust (App Core)</option>
                  <option value="dmz">dmz (Public Portals)</option>
                  <option value="db-tier">db-tier (PostgreSQL)</option>
                  <option value="noc">noc (Operations)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Source IP / CIDR</label>
                <input
                  type="text"
                  value={policySourceIp}
                  onChange={(e) => setPolicySourceIp(e.target.value)}
                  placeholder="any or 198.51.100.0/24"
                  className="w-full bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Dest IP</label>
                <input
                  type="text"
                  value={policyDestIp}
                  onChange={(e) => setPolicyDestIp(e.target.value)}
                  placeholder="any"
                  className="w-full bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Service Port(s)</label>
                <input
                  type="text"
                  value={policyServicePort}
                  onChange={(e) => setPolicyServicePort(e.target.value)}
                  placeholder="any or 80,443,5060"
                  className="w-full bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">Action</label>
              <select
                value={policyAction}
                onChange={(e) => setPolicyAction(e.target.value as any)}
                className="w-full bg-slate-950 border border-slate-700 p-2 text-xs font-mono text-white outline-none"
              >
                <option value="deny">Deny (Block with HTTP 403 & Log)</option>
                <option value="drop">Drop (Immediate Reject & Log)</option>
                <option value="quarantine">Quarantine (Isolate & Log Critical)</option>
                <option value="inspect">Inspect (Deep Packet Audit)</option>
                <option value="allow">Allow (Permit Zone Traffic)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">Description</label>
              <input
                type="text"
                value={policyDescription}
                onChange={(e) => setPolicyDescription(e.target.value)}
                placeholder="Rule rationale / audit note"
                className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <DialogFooter className="pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setAddPolicyModalOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingPolicy || !policyName.trim()}
                className="px-4 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
              >
                {submittingPolicy ? "Creating..." : "Create Security Policy"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
