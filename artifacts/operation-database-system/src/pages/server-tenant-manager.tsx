import React, { useState, useEffect, useCallback } from "react";
import { Link } from "wouter";
import {
  Server,
  Activity,
  Globe2,
  Cpu,
  HardDrive,
  Clock,
  RefreshCw,
  Plus,
  ExternalLink,
  Copy,
  Check,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  Play,
  Pause,
  Trash2,
  Edit2,
  Lock,
  Unlock,
  Wifi,
  Radio,
  Rocket,
  Search,
  CheckCircle2,
  Terminal,
  Network,
  Eye,
  EyeOff,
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

interface NetworkInterfaceMetric {
  name: string;
  address: string;
  family: string;
  internal: boolean;
  mac: string;
}

interface ServerMetrics {
  serverStatus: "healthy" | "degraded" | "lockdown";
  uptimeSeconds: number;
  osUptimeSeconds: number;
  hostname: string;
  platform: string;
  arch: string;
  nodeVersion: string;
  activeConnections: number;
  activeSessionsCount: number;
  totalRequests: number;
  totalThreatsBlocked: number;
  latencyMs: {
    p50: number;
    p95: number;
    p99: number;
    avg: number;
  };
  memory: {
    heapUsedMb: number;
    heapTotalMb: number;
    rssMb: number;
    systemTotalMb: number;
    systemFreeMb: number;
    systemUsedPercent: number;
  };
  cpu: {
    percent: number;
    cores: number;
    model: string;
    loadAvg: [number, number, number];
  };
  disk: {
    totalGb: number;
    usedGb: number;
    freeGb: number;
    usedPercent: number;
  };
  networkInterfaces: NetworkInterfaceMetric[];
  listeningPorts: number[];
  waf: {
    globalLockdown: boolean;
    strictnessLevel: string;
    activeBannedIpsCount: number;
    activeRoutesCount: number;
    activePoliciesCount: number;
  };
}

interface OrganizationRoute {
  id: number;
  tenantId: number;
  slug: string;
  appTitle: string;
  appDescription: string;
  domain: string;
  customDomain: string;
  domainVerified: boolean;
  domainVerificationToken: string;
  sslStatus: string;
  routeUrl: string;
  pathPrefix: string;
  targetPort: number;
  status: "active" | "suspended";
  visibility: "public" | "private";
  published: boolean;
  searchable: boolean;
  hasPasscode: boolean;
  version: number;
  deployedAt: string;
  rateLimitRpm: number;
  lockdown: boolean;
  activeConnections: number;
  requestCount: number;
  createdAt: string;
  updatedAt: string;
}

export default function ServerTenantManager() {
  const { toast } = useToast();
  const [metrics, setMetrics] = useState<ServerMetrics | null>(null);
  const [routes, setRoutes] = useState<OrganizationRoute[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [streamConnected, setStreamConnected] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [routeSearch, setRouteSearch] = useState("");
  const [visibilityFilter, setVisibilityFilter] = useState<"all" | "public" | "private">("all");

  // Modal states
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [qrModalRoute, setQrModalRoute] = useState<OrganizationRoute | null>(null);
  const [editModalRoute, setEditModalRoute] = useState<OrganizationRoute | null>(null);
  const [dnsModalRoute, setDnsModalRoute] = useState<{ route: OrganizationRoute; result?: any } | null>(null);
  const [deleteModalRoute, setDeleteModalRoute] = useState<OrganizationRoute | null>(null);
  const [deletingRoute, setDeletingRoute] = useState(false);

  // Create form state
  const [newAppTitle, setNewAppTitle] = useState("");
  const [newAppDescription, setNewAppDescription] = useState("");
  const [newTenantSlug, setNewTenantSlug] = useState("");
  const [newCustomDomain, setNewCustomDomain] = useState("");
  const [newDomain, setNewDomain] = useState("");
  const [newVisibility, setNewVisibility] = useState<"public" | "private">("public");
  const [newPublished, setNewPublished] = useState(true);
  const [newSearchable, setNewSearchable] = useState(true);
  const [newPasscode, setNewPasscode] = useState("");
  const [newPort, setNewPort] = useState(3000);
  const [newRpm, setNewRpm] = useState(120);
  const [submittingCreate, setSubmittingCreate] = useState(false);

  // Edit form state
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCustomDomain, setEditCustomDomain] = useState("");
  const [editDomain, setEditDomain] = useState("");
  const [editVisibility, setEditVisibility] = useState<"public" | "private">("public");
  const [editPublished, setEditPublished] = useState(true);
  const [editSearchable, setEditSearchable] = useState(true);
  const [editPasscode, setEditPasscode] = useState("");
  const [editClearPasscode, setEditClearPasscode] = useState(false);
  const [editPort, setEditPort] = useState(3000);
  const [editRpm, setEditRpm] = useState(120);
  const [submittingEdit, setSubmittingEdit] = useState(false);

  // Network diagnostics state
  const [diagTarget, setDiagTarget] = useState("127.0.0.1");
  const [diagPorts, setDiagPorts] = useState("22,53,80,443,3000,5060,5432,8080");
  const [diagMode, setDiagMode] = useState<"ping" | "port-scan" | "dns">("ping");
  const [diagRunning, setDiagRunning] = useState(false);
  const [diagResult, setDiagResult] = useState<any>(null);

  const fetchData = useCallback(async () => {
    try {
      setRefreshing(true);
      const [mRes, rRes] = await Promise.all([
        apiFetch<ServerMetrics>("/infra/server/metrics"),
        apiFetch<OrganizationRoute[]>("/infra/organization-routes"),
      ]);
      setMetrics(mRes);
      setRoutes(Array.isArray(rRes) ? rRes : []);
    } catch {
      toast({
        title: "Telemetry Sync Failed",
        description: "Could not retrieve live server metrics or published routes.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchData();
    const interval = setInterval(() => void fetchData(), 8000);
    return () => clearInterval(interval);
  }, [fetchData]);

  // Real-time SSE telemetry stream
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let source: EventSource | null = null;
    try {
      source = new EventSource(apiUrl("/infra/stream"), { withCredentials: true });
      source.addEventListener("ready", () => setStreamConnected(true));
      source.addEventListener("metrics", (evt) => {
        try {
          const parsed = JSON.parse((evt as MessageEvent).data) as ServerMetrics;
          setMetrics(parsed);
        } catch {
          // ignore malformed tick
        }
      });
      source.onerror = () => setStreamConnected(false);
    } catch {
      setStreamConnected(false);
    }
    return () => {
      source?.close();
    };
  }, []);

  const handleCopyLink = (slug: string, url: string) => {
    const fullUrl = url.startsWith("http") ? url : `${window.location.origin}${url}`;
    void navigator.clipboard.writeText(fullUrl);
    setCopiedSlug(slug);
    toast({
      title: "Live App Link Copied",
      description: fullUrl,
    });
    setTimeout(() => setCopiedSlug(null), 2000);
  };

  const handlePublishRoute = async (route: OrganizationRoute, publishNext?: boolean) => {
    try {
      const targetPublish = publishNext !== undefined ? publishNext : true;
      await apiFetch(`/infra/organization-routes/${route.id}/publish`, {
        method: "POST",
        body: JSON.stringify({ published: targetPublish }),
      });
      toast({
        title: targetPublish ? `Published ${route.slug} (v${route.version + 1})` : `Unpublished ${route.slug}`,
        description: targetPublish
          ? "Deployment bumped and live routing updated immediately."
          : "App switched to offline draft mode.",
      });
      void fetchData();
    } catch {
      toast({
        title: "Publish Failed",
        description: "Could not update publication state.",
        variant: "destructive",
      });
    }
  };

  const handleVerifyDomain = async (route: OrganizationRoute) => {
    try {
      const res = await apiFetch<{ ok: boolean; dns: any; route: OrganizationRoute }>(
        `/infra/organization-routes/${route.id}/verify-domain`,
        { method: "POST" },
      );
      setDnsModalRoute({ route: res.route || route, result: res.dns });
      toast({
        title: res.dns?.verified ? "Custom Domain Verified" : "DNS Verification Pending",
        description: res.dns?.verified
          ? `${res.dns.domain} is resolving and ready for SSL traffic.`
          : `Add the TXT or CNAME record for ${res.dns?.domain} and verify again.`,
        variant: res.dns?.verified ? "default" : "destructive",
      });
      void fetchData();
    } catch (err: any) {
      toast({
        title: "Verification Failed",
        description: err.message || "Could not verify custom domain DNS.",
        variant: "destructive",
      });
    }
  };

  const handleToggleSuspend = async (route: OrganizationRoute) => {
    const newStatus = route.status === "active" ? "suspended" : "active";
    try {
      await apiFetch(`/infra/organization-routes/${route.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: newStatus }),
      });
      toast({
        title: newStatus === "active" ? "Route Resumed" : "Route Suspended",
        description: `Traffic to ${route.slug} is now ${newStatus}.`,
      });
      void fetchData();
    } catch {
      toast({
        title: "Action Failed",
        description: "Could not toggle route status.",
        variant: "destructive",
      });
    }
  };

  const handleToggleLockdown = async (route: OrganizationRoute) => {
    const nextLockdown = !route.lockdown;
    try {
      await apiFetch(`/infra/organization-routes/${route.id}`, {
        method: "PATCH",
        body: JSON.stringify({ lockdown: nextLockdown }),
      });
      toast({
        title: nextLockdown ? "Tenant Lockdown Engaged" : "Tenant Lockdown Released",
        description: `Emergency lockdown for ${route.slug} is ${nextLockdown ? "ACTIVE" : "DISABLED"}.`,
        variant: nextLockdown ? "destructive" : "default",
      });
      void fetchData();
    } catch {
      toast({
        title: "Lockdown Toggle Failed",
        description: "Could not change tenant lockdown state.",
        variant: "destructive",
      });
    }
  };

  const handleConfirmDeleteRoute = async () => {
    if (!deleteModalRoute) return;
    setDeletingRoute(true);
    try {
      await apiFetch(`/infra/organization-routes/${deleteModalRoute.id}`, {
        method: "DELETE",
      });
      toast({
        title: "App Route Deleted",
        description: `Route for ${deleteModalRoute.slug} removed from routing table.`,
      });
      setDeleteModalRoute(null);
      void fetchData();
    } catch {
      toast({
        title: "Delete Failed",
        description: "Could not remove route.",
        variant: "destructive",
      });
    } finally {
      setDeletingRoute(false);
    }
  };

  const handleCreateRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTenantSlug.trim() && !newAppTitle.trim()) return;
    setSubmittingCreate(true);
    try {
      await apiFetch("/infra/organization-routes", {
        method: "POST",
        body: JSON.stringify({
          slug: newTenantSlug.trim() || undefined,
          appTitle: newAppTitle.trim() || undefined,
          appDescription: newAppDescription.trim() || undefined,
          customDomain: newCustomDomain.trim() || undefined,
          domain: newDomain.trim() || undefined,
          visibility: newVisibility,
          published: newPublished,
          searchable: newSearchable,
          accessPasscode: newPasscode.trim() || undefined,
          targetPort: Number(newPort) || 3000,
          rateLimitRpm: Number(newRpm) || 120,
        }),
      });
      toast({
        title: "Organization App Provisioned",
        description: `Live route generated (${newVisibility.toUpperCase()}).`,
      });
      setCreateModalOpen(false);
      setNewAppTitle("");
      setNewAppDescription("");
      setNewTenantSlug("");
      setNewCustomDomain("");
      setNewDomain("");
      setNewPasscode("");
      void fetchData();
    } catch (err: any) {
      toast({
        title: "Creation Failed",
        description: err.message || "Failed to generate published app link.",
        variant: "destructive",
      });
    } finally {
      setSubmittingCreate(false);
    }
  };

  const handleSaveEditRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalRoute) return;
    setSubmittingEdit(true);
    try {
      await apiFetch(`/infra/organization-routes/${editModalRoute.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          appTitle: editTitle.trim(),
          appDescription: editDescription.trim(),
          customDomain: editCustomDomain.trim(),
          domain: editDomain.trim(),
          visibility: editVisibility,
          published: editPublished,
          searchable: editSearchable,
          accessPasscode: editPasscode.trim() || undefined,
          clearPasscode: editClearPasscode,
          targetPort: Number(editPort) || 3000,
          rateLimitRpm: Number(editRpm) || 120,
          slug: editModalRoute.slug,
        }),
      });
      toast({
        title: "Deployment Settings Updated",
        description: `Updated publishing & domain settings for ${editModalRoute.slug}.`,
      });
      setEditModalRoute(null);
      void fetchData();
    } catch (err: any) {
      toast({
        title: "Update Failed",
        description: err.message || "Failed to update route.",
        variant: "destructive",
      });
    } finally {
      setSubmittingEdit(false);
    }
  };

  const handleRunDiagnostics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!diagTarget.trim()) return;
    setDiagRunning(true);
    setDiagResult(null);
    try {
      if (diagMode === "ping") {
        const res = await apiFetch("/infra/diagnostics/ping", {
          method: "POST",
          body: JSON.stringify({ target: diagTarget.trim() }),
        });
        setDiagResult({ mode: "ping", data: res });
      } else if (diagMode === "port-scan") {
        const ports = diagPorts
          .split(",")
          .map((p) => Number(p.trim()))
          .filter((n) => Number.isInteger(n) && n > 0 && n <= 65535);
        const res = await apiFetch("/infra/diagnostics/port-scan", {
          method: "POST",
          body: JSON.stringify({ target: diagTarget.trim(), ports }),
        });
        setDiagResult({ mode: "port-scan", data: res });
      } else {
        const res = await apiFetch("/infra/diagnostics/dns-verify", {
          method: "POST",
          body: JSON.stringify({ domain: diagTarget.trim() }),
        });
        setDiagResult({ mode: "dns", data: res });
      }
    } catch (err: any) {
      toast({
        title: "Diagnostics Error",
        description: err.message || "Could not run diagnostic probe.",
        variant: "destructive",
      });
    } finally {
      setDiagRunning(false);
    }
  };

  const formatUptime = (seconds: number) => {
    const d = Math.floor(seconds / 86400);
    const h = Math.floor((seconds % 86400) / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    return `${m}m ${s}s`;
  };

  const filteredRoutes = routes.filter((r) => {
    if (visibilityFilter !== "all" && r.visibility !== visibilityFilter) return false;
    const q = routeSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      r.slug.toLowerCase().includes(q) ||
      (r.appTitle || "").toLowerCase().includes(q) ||
      (r.customDomain || "").toLowerCase().includes(q) ||
      (r.domain || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 sm:p-6 lg:p-8 font-sans">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-800">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
              <Server className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-xl font-bold tracking-tight text-white">
                  Server Telemetry & App Publisher
                </h1>
                <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
                  Cloud Admin Only
                </span>
                <span
                  className={`text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 border inline-flex items-center gap-1 ${
                    streamConnected
                      ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                      : "bg-slate-900 text-slate-400 border-slate-700"
                  }`}
                >
                  <Radio className="w-3 h-3" />
                  {streamConnected ? "Live SSE Telemetry" : "Polling 8s"}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Real OS hardware metrics, live network diagnostics, Replit-style Public/Private app publishing, and custom domain routing (`.com`, `.org`).
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap self-start sm:self-auto">
          <Link
            href="/apps"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 hover:border-indigo-500 text-indigo-300 transition-colors"
          >
            <Globe2 className="w-3.5 h-3.5" />
            Public Directory
          </Link>
          <button
            onClick={() => void fetchData()}
            disabled={refreshing || loading}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 hover:border-slate-600 text-slate-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin text-indigo-400" : ""}`} />
            Sync
          </button>
          <button
            onClick={() => setCreateModalOpen(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition-colors"
          >
            <Rocket className="w-4 h-4" />
            Publish New App / Domain
          </button>
        </div>
      </div>

      {/* Top Real OS & Server Telemetry NOC Grid */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3 my-6">
        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Server State</span>
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span
              className={`w-2 h-2 ${
                metrics?.serverStatus === "healthy"
                  ? "bg-emerald-400 animate-pulse"
                  : metrics?.serverStatus === "lockdown"
                  ? "bg-rose-500 animate-ping"
                  : "bg-amber-400"
              }`}
            />
            <span className="text-base font-bold font-mono uppercase text-white">
              {metrics?.serverStatus ?? "ONLINE"}
            </span>
          </div>
          <div className="text-[11px] text-slate-400 font-mono mt-1 truncate" title={metrics?.hostname}>
            Node {metrics?.nodeVersion || "v22"} • {metrics?.hostname || "host"}
          </div>
        </div>

        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Uptime</span>
            <Clock className="w-3.5 h-3.5 text-indigo-400" />
          </div>
          <div className="text-base font-bold font-mono text-white mt-1">
            {metrics ? formatUptime(metrics.uptimeSeconds ?? 0) : "--"}
          </div>
          <div className="text-[11px] text-slate-400 font-mono mt-1">
            OS: {metrics ? formatUptime(metrics.osUptimeSeconds ?? 0) : "--"}
          </div>
        </div>

        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>CPU & Load</span>
            <Cpu className="w-3.5 h-3.5 text-amber-400" />
          </div>
          <div className="text-base font-bold font-mono text-white mt-1">
            {metrics?.cpu ? `${metrics.cpu.percent ?? 0}%` : "--"}{" "}
            <span className="text-xs text-slate-400 font-normal">({metrics?.cpu?.cores ?? 0}c)</span>
          </div>
          <div className="text-[11px] text-slate-400 font-mono mt-1">
            Load: {metrics?.cpu?.loadAvg?.join(" / ") ?? "0 / 0 / 0"}
          </div>
        </div>

        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>System RAM</span>
            <HardDrive className="w-3.5 h-3.5 text-purple-400" />
          </div>
          <div className="text-base font-bold font-mono text-white mt-1">
            {metrics?.memory ? `${metrics.memory.systemUsedPercent ?? 0}%` : "--"}{" "}
            <span className="text-xs text-slate-400 font-normal">
              ({metrics?.memory ? `${Math.round(((metrics.memory.systemTotalMb ?? 0) - (metrics.memory.systemFreeMb ?? 0)) / 1024 * 10) / 10}G` : "--"})
            </span>
          </div>
          <div className="text-[11px] text-slate-400 font-mono mt-1">
            Node RSS: {metrics?.memory?.rssMb ?? 0}MB / Heap: {metrics?.memory?.heapUsedMb ?? 0}MB
          </div>
        </div>

        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Disk / Latency</span>
            <Wifi className="w-3.5 h-3.5 text-cyan-400" />
          </div>
          <div className="text-base font-bold font-mono text-white mt-1">
            {metrics?.disk ? `${metrics.disk.usedPercent ?? 0}%` : "--"} Disk
          </div>
          <div className="text-[11px] text-slate-400 font-mono mt-1">
            {metrics?.disk ? `${metrics.disk.usedGb ?? 0}/${metrics.disk.totalGb ?? 0}GB` : "--"} • p95 {metrics?.latencyMs?.p95 ?? 0}ms
          </div>
        </div>

        <div className="p-3.5 bg-slate-900/90 border border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-1">
            <span>Traffic / Apps</span>
            <Globe2 className="w-3.5 h-3.5 text-blue-400" />
          </div>
          <div className="text-base font-bold font-mono text-white mt-1">
            {routes.filter((r) => r.published).length} / {routes.length} Live
          </div>
          <div className="text-[11px] text-slate-400 font-mono mt-1">
            {(metrics?.totalRequests ?? 0).toLocaleString()} reqs • {metrics?.activeSessionsCount ?? 0} IPs
          </div>
        </div>
      </div>

      {/* Real Hardware Interfaces & Listening TCP Ports + Diagnostics */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {/* Network Interfaces & Open Listening Ports */}
        <div className="bg-slate-900/80 border border-slate-800 p-4 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Network className="w-4 h-4 text-cyan-400" />
              Host OS Interfaces & TCP Listeners
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
              {metrics?.platform ?? "Linux"} ({metrics?.arch ?? "x64"}) • {metrics?.cpu?.model ?? ""}
            </p>
          </div>

          <div>
            <div className="text-[11px] font-mono text-slate-400 uppercase mb-1.5">
              Listening TCP Ports (Live Kernel Table)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(metrics?.listeningPorts ?? []).length === 0 ? (
                <span className="text-xs font-mono text-slate-500">Scanning sockets...</span>
              ) : (
                (metrics?.listeningPorts ?? []).map((port) => (
                  <span
                    key={port}
                    className="px-2 py-0.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 font-mono text-[11px]"
                  >
                    :{port}
                  </span>
                ))
              )}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-mono text-slate-400 uppercase mb-1.5">
              Active Network Interfaces
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
              {(metrics?.networkInterfaces ?? []).map((iface, i) => (
                <div
                  key={`${iface.name}-${iface.address}-${i}`}
                  className="p-2 bg-slate-950 border border-slate-800 flex items-center justify-between text-[11px] font-mono"
                >
                  <div>
                    <span className="text-indigo-300 font-bold">{iface.name}</span>
                    <span className="text-slate-500 ml-1.5">({iface.family})</span>
                  </div>
                  <div className="text-slate-200">{iface.address}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Real Network Diagnostics Runner */}
        <div className="lg:col-span-2 bg-slate-900/80 border border-slate-800 p-4 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Terminal className="w-4 h-4 text-indigo-400" />
                Real-Time Network & DNS Diagnostics
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Execute real ICMP/TCP RTT pings, parallel TCP port scans, and live A/CNAME/TXT DNS checks.
              </p>
            </div>
            <div className="flex items-center gap-1 bg-slate-950 p-1 border border-slate-800 text-[11px] font-mono">
              {(["ping", "port-scan", "dns"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setDiagMode(m);
                    setDiagResult(null);
                  }}
                  className={`px-2.5 py-1 uppercase transition-colors ${
                    diagMode === m ? "bg-indigo-600 text-white" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <form onSubmit={handleRunDiagnostics} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className={diagMode === "port-scan" ? "sm:col-span-2" : "sm:col-span-3"}>
              <label className="block text-[11px] font-mono text-slate-400 mb-1">
                {diagMode === "dns" ? "Custom Domain Name" : "Target IP or Hostname"}
              </label>
              <input
                type="text"
                value={diagTarget}
                onChange={(e) => setDiagTarget(e.target.value)}
                placeholder={diagMode === "dns" ? "e.g. digi-touch.com or example.org" : "e.g. 127.0.0.1 or cloudflare.com"}
                className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            {diagMode === "port-scan" && (
              <div className="sm:col-span-1">
                <label className="block text-[11px] font-mono text-slate-400 mb-1">Ports</label>
                <input
                  type="text"
                  value={diagPorts}
                  onChange={(e) => setDiagPorts(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 px-2.5 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
            )}

            <div className="sm:col-span-1 flex items-end">
              <button
                type="submit"
                disabled={diagRunning || !diagTarget.trim()}
                className="w-full py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-mono font-bold disabled:opacity-50"
              >
                {diagRunning ? "Running..." : `Run ${diagMode.toUpperCase()}`}
              </button>
            </div>
          </form>

          {diagResult && (
            <div className="p-3 bg-slate-950 border border-slate-800 text-xs font-mono space-y-2 max-h-44 overflow-y-auto">
              {diagResult.mode === "ping" && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-white font-bold">
                      Target: {diagResult.data.target} ({diagResult.data.resolvedIp || "unresolved"})
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[10px] uppercase ${
                        diagResult.data.status === "reachable"
                          ? "bg-emerald-500/20 text-emerald-400"
                          : "bg-rose-500/20 text-rose-400"
                      }`}
                    >
                      {diagResult.data.status} via {diagResult.data.method}
                    </span>
                  </div>
                  <div className="text-slate-300">
                    Packets: {diagResult.data.packetsReceived}/{diagResult.data.packetsSent} received (
                    {diagResult.data.packetLossPercent}% loss) • DNS {diagResult.data.dnsMs}ms • RTT min/avg/max:{" "}
                    {diagResult.data.rtt?.min}/{diagResult.data.rtt?.avg}/{diagResult.data.rtt?.max}ms
                  </div>
                </div>
              )}

              {diagResult.mode === "port-scan" && (
                <div className="space-y-2">
                  <div className="text-slate-300">
                    Host: {diagResult.data.target} ({diagResult.data.resolvedIp}) — {diagResult.data.scannedPorts} ports scanned
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(diagResult.data.ports || []).map((p: any) => (
                      <span
                        key={p.port}
                        className={`px-2 py-0.5 border text-[11px] ${
                          p.status === "open"
                            ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                            : p.status === "closed"
                            ? "bg-slate-900 border-slate-700 text-slate-400"
                            : "bg-rose-500/10 border-rose-500/20 text-rose-300"
                        }`}
                      >
                        :{p.port} ({p.service}) {p.status.toUpperCase()} {p.latencyMs}ms
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {diagResult.mode === "dns" && (
                <div className="space-y-1 text-slate-300">
                  <div className="font-bold text-white">
                    DNS Lookup for {diagResult.data.domain}:{" "}
                    <span className={diagResult.data.dnsResolving ? "text-emerald-400" : "text-amber-400"}>
                      {diagResult.data.dnsResolving ? "RESOLVING" : "NO A/CNAME RECORD FOUND"}
                    </span>
                  </div>
                  <div>A: {(diagResult.data.aRecords || []).join(", ") || "none"}</div>
                  <div>CNAME: {(diagResult.data.cnameRecords || []).join(", ") || "none"}</div>
                  <div>TXT: {(diagResult.data.txtRecords || []).join(" | ") || "none"}</div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Replit-Style App Publisher & Custom Domain Routing Table */}
      <div className="space-y-6">
        <div className="bg-slate-900/80 border border-slate-800">
          <div className="p-4 border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Rocket className="w-4 h-4 text-indigo-400" />
                Published Apps, Visibility Controls & Custom Domains (.com / .org)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Auto-generate live `/org/:slug` links, set apps Public or Private (with passcode), and bind company domains like `https://digi-touch.com`.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                <input
                  type="search"
                  value={routeSearch}
                  onChange={(e) => setRouteSearch(e.target.value)}
                  placeholder="Search apps or domains..."
                  className="bg-slate-950 border border-slate-700 pl-8 pr-3 py-1 text-xs font-mono text-white outline-none w-48"
                />
              </div>

              <select
                value={visibilityFilter}
                onChange={(e) => setVisibilityFilter(e.target.value as any)}
                className="bg-slate-950 border border-slate-700 px-2.5 py-1 text-xs font-mono text-white outline-none"
              >
                <option value="all">All Visibility ({routes.length})</option>
                <option value="public">Public ({routes.filter((r) => r.visibility === "public").length})</option>
                <option value="private">Private ({routes.filter((r) => r.visibility === "private").length})</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/60 border-b border-slate-800 text-slate-400 font-mono uppercase tracking-wider text-[11px]">
                <tr>
                  <th className="py-2.5 px-4">App / Organization</th>
                  <th className="py-2.5 px-4">Live Auto-Generated Link</th>
                  <th className="py-2.5 px-4">Custom Domain</th>
                  <th className="py-2.5 px-4">Visibility</th>
                  <th className="py-2.5 px-4">Publish State</th>
                  <th className="py-2.5 px-4">Traffic / RPM</th>
                  <th className="py-2.5 px-4">Lockdown</th>
                  <th className="py-2.5 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {filteredRoutes.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No matching organization apps found. Click &quot;Publish New App / Domain&quot; to launch one.
                    </td>
                  </tr>
                ) : (
                  filteredRoutes.map((route) => {
                    const routeUrl = route.routeUrl || `/org/${route.slug}`;
                    const origin = typeof window !== "undefined" ? window.location.origin : "";
                    const fullLink = routeUrl.startsWith("http")
                      ? routeUrl
                      : `${origin}${routeUrl}`;
                    const domainTarget = route.customDomain || (route.domain ? `${route.slug}.${route.domain}` : "");

                    return (
                      <tr
                        key={route.id}
                        className={`hover:bg-slate-800/40 transition-colors ${
                          route.lockdown ? "bg-rose-950/10" : ""
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-white">{route.appTitle || route.slug}</div>
                          <div className="text-[11px] font-mono text-indigo-400">
                            /{route.slug} • v{route.version || 1}
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5">
                            <code className="text-indigo-300 font-mono text-[11px] bg-indigo-950/40 px-2 py-0.5 border border-indigo-900/60">
                              {routeUrl}
                            </code>
                            <button
                              onClick={() => handleCopyLink(route.slug, routeUrl)}
                              title="Copy URL"
                              className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white"
                            >
                              {copiedSlug === route.slug ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              onClick={() => setQrModalRoute(route)}
                              title="QR Code"
                              className="p-1 hover:bg-slate-800 text-slate-400 hover:text-white"
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                            <a
                              href={fullLink}
                              target="_blank"
                              rel="noreferrer"
                              title="Open Live Link"
                              className="p-1 hover:bg-slate-800 text-slate-400 hover:text-indigo-400"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </td>

                        <td className="py-3 px-4 font-mono">
                          {domainTarget ? (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 text-slate-200">
                                <Globe2 className="w-3 h-3 text-cyan-400 shrink-0" />
                                <span className="truncate max-w-[160px]">{domainTarget}</span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`text-[10px] px-1.5 py-0.2 border ${
                                    route.domainVerified
                                      ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                      : "bg-amber-500/10 text-amber-300 border-amber-500/20"
                                  }`}
                                >
                                  {route.domainVerified ? "Verified SSL" : "DNS Pending"}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleVerifyDomain(route)}
                                  className="text-[10px] text-indigo-400 hover:underline"
                                >
                                  Verify DNS
                                </button>
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-500 text-[11px]">No custom domain</span>
                          )}
                        </td>

                        <td className="py-3 px-4 font-mono">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] uppercase font-semibold border ${
                              route.visibility === "private"
                                ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                                : "bg-indigo-500/10 text-indigo-300 border-indigo-500/30"
                            }`}
                          >
                            {route.visibility === "private" ? (
                              <>
                                <EyeOff className="w-3 h-3" /> Private {route.hasPasscode ? "• Key" : ""}
                              </>
                            ) : (
                              <>
                                <Eye className="w-3 h-3" /> Public {route.searchable ? "• Indexed" : ""}
                              </>
                            )}
                          </span>
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 font-mono text-[10px] uppercase font-semibold border ${
                                route.published && route.status === "active"
                                  ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                                  : "bg-slate-800 text-slate-300 border-slate-700"
                              }`}
                            >
                              {route.published ? (route.status === "active" ? "Published" : "Suspended") : "Draft"}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handlePublishRoute(route, !route.published)}
                              title={route.published ? "Republish / Bump Version" : "Publish Now"}
                              className="text-[10px] font-mono text-indigo-400 hover:underline"
                            >
                              {route.published ? "Unpublish" : "Publish"}
                            </button>
                          </div>
                        </td>

                        <td className="py-3 px-4 font-mono text-slate-300">
                          <div>{route.requestCount} reqs</div>
                          <div className="text-[10px] text-slate-400">
                            :{route.targetPort} • {route.rateLimitRpm} RPM
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          <button
                            onClick={() => void handleToggleLockdown(route)}
                            className={`flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono font-medium transition-colors ${
                              route.lockdown
                                ? "bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30"
                                : "bg-slate-800 text-slate-400 border border-slate-700 hover:text-slate-200"
                            }`}
                          >
                            {route.lockdown ? (
                              <>
                                <Lock className="w-3 h-3 text-rose-400" />
                                <span>LOCKED</span>
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3 h-3 text-slate-400" />
                                <span>NORMAL</span>
                              </>
                            )}
                          </button>
                        </td>

                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => void handlePublishRoute(route, true)}
                              title="Republish (Bump Version)"
                              className="p-1.5 text-indigo-400 hover:text-white bg-slate-800/80 hover:bg-indigo-600 transition-colors"
                            >
                              <Rocket className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => {
                                setEditModalRoute(route);
                                setEditTitle(route.appTitle || "");
                                setEditDescription(route.appDescription || "");
                                setEditCustomDomain(route.customDomain || "");
                                setEditDomain(route.domain || "");
                                setEditVisibility(route.visibility || "public");
                                setEditPublished(route.published !== false);
                                setEditSearchable(route.searchable !== false);
                                setEditPasscode("");
                                setEditClearPasscode(false);
                                setEditPort(route.targetPort);
                                setEditRpm(route.rateLimitRpm);
                              }}
                              title="Edit App & Domain"
                              className="p-1.5 text-slate-400 hover:text-white bg-slate-800/80 hover:bg-slate-800 transition-colors"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => void handleToggleSuspend(route)}
                              title={route.status === "active" ? "Suspend Route" : "Resume Route"}
                              className="p-1.5 text-slate-400 hover:text-amber-400 bg-slate-800/80 hover:bg-slate-800 transition-colors"
                            >
                              {route.status === "active" ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              onClick={() => setDeleteModalRoute(route)}
                              title="Delete Route"
                              className="p-1.5 text-slate-400 hover:text-rose-400 bg-slate-800/80 hover:bg-slate-800 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Multi-Tenant & Domain Architecture Info */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 bg-slate-900/60 border border-slate-800">
            <div className="flex items-center gap-2 text-indigo-400 font-semibold text-xs mb-2">
              <ShieldCheck className="w-4 h-4" />
              <span>Public & Private Access Control</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Publish portals publicly into Google & `/apps` directory search, or restrict Private apps to signed-in workspace members and encrypted passcode holders.
            </p>
          </div>

          <div className="p-4 bg-slate-900/60 border border-slate-800">
            <div className="flex items-center gap-2 text-emerald-400 font-semibold text-xs mb-2">
              <Globe2 className="w-4 h-4" />
              <span>Multi-Company Custom Domains</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Bind `.com`, `.org`, or any custom domain (e.g. `digi-touch.com`) directly to an organization namespace with live DNS TXT/CNAME verification.
            </p>
          </div>

          <div className="p-4 bg-slate-900/60 border border-slate-800">
            <div className="flex items-center gap-2 text-rose-400 font-semibold text-xs mb-2">
              <ShieldAlert className="w-4 h-4" />
              <span>Instant Per-Tenant Lockdown</span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Engage emergency lockdown on any individual company route or custom domain in one click without affecting other hosted tenants.
            </p>
          </div>
        </div>
      </div>

      {/* Modal: Publish New App / Custom Domain */}
      <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
        <DialogContent className="bg-slate-900 border border-slate-800 text-slate-100 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
              <Rocket className="w-4 h-4 text-indigo-400" />
              Publish Organization App & Generate Live Link
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              Auto-generate a live portal URL, choose Public or Private visibility, and optionally attach a custom domain.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateRoute} className="space-y-3.5 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">
                  App / Company Title <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newAppTitle}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNewAppTitle(val);
                    if (!newTenantSlug) {
                      setNewTenantSlug(val.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 32));
                    }
                  }}
                  placeholder="e.g. Digi-Touch Global"
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">
                  Auto-Slug / Live Path <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newTenantSlug}
                  onChange={(e) => setNewTenantSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                  placeholder="e.g. digi-touch"
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">Description</label>
              <input
                type="text"
                value={newAppDescription}
                onChange={(e) => setNewAppDescription(e.target.value)}
                placeholder="Customer support, telecom routing, and NOC operations portal"
                className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">
                  Custom Domain (.com / .org)
                </label>
                <input
                  type="text"
                  value={newCustomDomain}
                  onChange={(e) => setNewCustomDomain(e.target.value)}
                  placeholder="e.g. digi-touch.com or portal.org"
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">
                  Subdomain Base (Optional)
                </label>
                <input
                  type="text"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  placeholder="e.g. apps.digi-touch.com"
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Visibility</label>
                <select
                  value={newVisibility}
                  onChange={(e) => setNewVisibility(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-700 p-2 text-xs font-mono text-white outline-none"
                >
                  <option value="public">Public (Anyone + Indexed)</option>
                  <option value="private">Private (Auth / Passcode)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">
                  {newVisibility === "private" ? "Private Passcode (Optional)" : "Directory Search"}
                </label>
                {newVisibility === "private" ? (
                  <input
                    type="password"
                    value={newPasscode}
                    onChange={(e) => setNewPasscode(e.target.value)}
                    placeholder="Optional unlock code"
                    className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                  />
                ) : (
                  <label className="flex items-center gap-2 p-2 bg-slate-950 border border-slate-700 text-xs font-mono text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={newSearchable}
                      onChange={(e) => setNewSearchable(e.target.checked)}
                    />
                    List in /apps Directory
                  </label>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 items-end">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Target Port</label>
                <input
                  type="number"
                  value={newPort}
                  onChange={(e) => setNewPort(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Rate Limit (RPM)</label>
                <input
                  type="number"
                  value={newRpm}
                  onChange={(e) => setNewRpm(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
              <label className="flex items-center gap-2 p-2 bg-slate-950 border border-slate-700 text-xs font-mono text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newPublished}
                  onChange={(e) => setNewPublished(e.target.checked)}
                />
                Publish Now
              </label>
            </div>

            <DialogFooter className="pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setCreateModalOpen(false)}
                className="px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingCreate || (!newTenantSlug.trim() && !newAppTitle.trim())}
                className="px-4 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
              >
                {submittingCreate ? "Provisioning..." : "Create & Publish Link"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Edit Route & Domain */}
      <Dialog open={Boolean(editModalRoute)} onOpenChange={() => setEditModalRoute(null)}>
        <DialogContent className="bg-slate-900 border border-slate-800 text-slate-100 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
              <Edit2 className="w-4 h-4 text-indigo-400" />
              Configure App & Custom Domain: {editModalRoute?.slug}
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveEditRoute} className="space-y-3.5 py-2">
            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">App Title</label>
              <input
                type="text"
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-mono text-slate-300 mb-1">Description</label>
              <input
                type="text"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Custom Domain</label>
                <input
                  type="text"
                  value={editCustomDomain}
                  onChange={(e) => setEditCustomDomain(e.target.value)}
                  placeholder="https://digi-touch.com"
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Subdomain Base</label>
                <input
                  type="text"
                  value={editDomain}
                  onChange={(e) => setEditDomain(e.target.value)}
                  placeholder="apps.example.org"
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Visibility</label>
                <select
                  value={editVisibility}
                  onChange={(e) => setEditVisibility(e.target.value as any)}
                  className="w-full bg-slate-950 border border-slate-700 p-2 text-xs font-mono text-white outline-none"
                >
                  <option value="public">Public</option>
                  <option value="private">Private</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">New Private Passcode</label>
                <input
                  type="password"
                  value={editPasscode}
                  onChange={(e) => setEditPasscode(e.target.value)}
                  placeholder={editModalRoute?.hasPasscode ? "Keep existing or enter new" : "Set passcode"}
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs font-mono text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editPublished}
                  onChange={(e) => setEditPublished(e.target.checked)}
                />
                Published Live
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editSearchable}
                  onChange={(e) => setEditSearchable(e.target.checked)}
                />
                Searchable in /apps & Sitemap
              </label>
              {editModalRoute?.hasPasscode && (
                <label className="flex items-center gap-1.5 cursor-pointer text-amber-300">
                  <input
                    type="checkbox"
                    checked={editClearPasscode}
                    onChange={(e) => setEditClearPasscode(e.target.checked)}
                  />
                  Remove Passcode
                </label>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Target Port</label>
                <input
                  type="number"
                  value={editPort}
                  onChange={(e) => setEditPort(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-mono text-slate-300 mb-1">Rate Limit (RPM)</label>
                <input
                  type="number"
                  value={editRpm}
                  onChange={(e) => setEditRpm(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
            </div>

            <DialogFooter className="pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setEditModalRoute(null)}
                className="px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingEdit}
                className="px-4 py-1.5 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-50"
              >
                {submittingEdit ? "Saving..." : "Save Changes"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: DNS Verification Inspector */}
      <Dialog open={Boolean(dnsModalRoute)} onOpenChange={() => setDnsModalRoute(null)}>
        <DialogContent className="bg-slate-900 border border-slate-800 text-slate-100 sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Custom Domain DNS Configuration
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              Add these records at your domain registrar (Cloudflare, Namecheap, GoDaddy) to route custom traffic cleanly.
            </DialogDescription>
          </DialogHeader>

          {dnsModalRoute && (
            <div className="space-y-3 text-xs font-mono py-2">
              <div className="p-3 bg-slate-950 border border-slate-800 space-y-1.5">
                <div className="text-slate-400">Domain: <span className="text-white">{dnsModalRoute.result?.domain}</span></div>
                <div className="text-slate-400">
                  Status:{" "}
                  <span className={dnsModalRoute.result?.verified ? "text-emerald-400 font-bold" : "text-amber-300 font-bold"}>
                    {dnsModalRoute.result?.verified ? "VERIFIED & ACTIVE" : "PENDING DNS PROPAGATION"}
                  </span>
                </div>
                <div className="text-slate-400">A Records: {(dnsModalRoute.result?.aRecords || []).join(", ") || "none"}</div>
                <div className="text-slate-400">CNAME Records: {(dnsModalRoute.result?.cnameRecords || []).join(", ") || "none"}</div>
              </div>

              <div className="p-3 bg-indigo-950/30 border border-indigo-800/50 space-y-1">
                <div className="text-indigo-300 font-bold">Required TXT Verification Record:</div>
                <div className="text-slate-300">Host: _digitouch.{dnsModalRoute.result?.domain}</div>
                <div className="text-emerald-300 break-all">Value: {dnsModalRoute.route.domainVerificationToken}</div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal: QR Code */}
      <Dialog open={Boolean(qrModalRoute)} onOpenChange={() => setQrModalRoute(null)}>
        <DialogContent className="bg-slate-900 border border-slate-800 text-slate-100 sm:max-w-sm text-center">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center justify-center gap-2">
              <QrCode className="w-4 h-4 text-indigo-400" />
              Isolated Organization Link
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              Direct access link for {qrModalRoute?.appTitle || qrModalRoute?.slug}
            </DialogDescription>
          </DialogHeader>

          {qrModalRoute && (() => {
            const qrRouteUrl = qrModalRoute.routeUrl || `/org/${qrModalRoute.slug}`;
            const qrOrigin = typeof window !== "undefined" ? window.location.origin : "";
            const qrFullUrl = qrRouteUrl.startsWith("http") ? qrRouteUrl : `${qrOrigin}${qrRouteUrl}`;
            return (
            <div className="py-4 flex flex-col items-center gap-3">
              <div className="p-3 bg-white border border-slate-200">
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(qrFullUrl)}`}
                  alt="QR Code"
                  className="w-44 h-44"
                />
              </div>
              <code className="text-[11px] font-mono text-indigo-300 break-all bg-slate-950 p-2 border border-slate-800">
                {qrFullUrl}
              </code>
            </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Modal: Confirm Delete Route */}
      <Dialog open={Boolean(deleteModalRoute)} onOpenChange={() => setDeleteModalRoute(null)}>
        <DialogContent className="bg-slate-900 border border-slate-800 text-slate-100 sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-white flex items-center gap-2">
              <Trash2 className="w-4 h-4 text-rose-400" />
              Delete Published App Route
            </DialogTitle>
            <DialogDescription className="text-xs text-slate-400">
              Delete published app route &apos;{deleteModalRoute?.slug}&apos;? External visitors will immediately receive HTTP 404.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setDeleteModalRoute(null)}
              disabled={deletingRoute}
              className="px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDeleteRoute()}
              disabled={deletingRoute}
              className="px-4 py-1.5 text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50"
            >
              {deletingRoute ? "Deleting..." : "Delete Route"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
