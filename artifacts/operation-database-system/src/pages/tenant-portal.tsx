import React, { useState, useEffect, useCallback } from "react";
import { useRoute, Link } from "wouter";
import {
  Building2,
  ShieldCheck,
  Server,
  Lock,
  ArrowRight,
  LifeBuoy,
  AlertTriangle,
  Radio,
  KeyRound,
  Globe2,
  CheckCircle2,
  EyeOff,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

interface OrgData {
  ok: boolean;
  slug: string;
  name: string;
  description?: string;
  plan: string;
  domain: string;
  customDomain?: string;
  domainVerified?: boolean;
  sslStatus?: string;
  routeUrl: string;
  targetPort: number;
  status: string;
  visibility?: "public" | "private";
  published?: boolean;
  version?: number;
  deployedAt?: string;
  error?: string;
}

export default function TenantPortal() {
  const [, params] = useRoute("/org/:slug");
  const slug = params?.slug ?? "";
  const [data, setData] = useState<OrgData | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [passcode, setPasscode] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState("");

  const loadPortal = useCallback(async () => {
    if (!slug) return;
    setLoading(true);
    setErrorStatus(null);
    setErrorMessage("");
    try {
      const json = await apiFetch<OrgData>(`/public/org-link/${encodeURIComponent(slug)}`);
      setData(json);
    } catch (err: any) {
      setErrorStatus(err?.status ?? 500);
      setErrorMessage(err?.message || "Unable to load organization portal.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    void loadPortal();
  }, [loadPortal]);

  // Update SEO document title and robots tag based on Public/Private visibility
  useEffect(() => {
    if (data?.name) {
      document.title = `${data.name} | Digi-Touch Portal`;
    } else if (slug) {
      document.title = `${slug} | Organization Portal`;
    }

    let robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!robotsMeta) {
      robotsMeta = document.createElement("meta");
      robotsMeta.name = "robots";
      document.head.appendChild(robotsMeta);
    }
    if (errorStatus === 401 || data?.visibility === "private" || errorStatus === 503 || errorStatus === 423) {
      robotsMeta.content = "noindex, nofollow";
    } else if (data?.published !== false) {
      robotsMeta.content = "index, follow";
    }
  }, [data, errorStatus, slug]);

  const handleUnlockPrivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) return;
    setUnlocking(true);
    setUnlockError("");
    try {
      await apiFetch(`/public/org-link/${encodeURIComponent(slug)}/unlock`, {
        method: "POST",
        body: JSON.stringify({ passcode: passcode.trim() }),
      });
      setPasscode("");
      await loadPortal();
    } catch (err: any) {
      setUnlockError(err?.message || "Invalid access passcode.");
    } finally {
      setUnlocking(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center font-mono text-xs">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 bg-indigo-500 animate-pulse" />
          <span>Resolving organization routing namespace for {slug}...</span>
        </div>
      </div>
    );
  }

  // Handle Private Visibility Gate
  if (errorStatus === 401) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-indigo-500/40 p-6 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-500/15 border border-indigo-500/30 text-indigo-400">
              <EyeOff className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white">Private Organization App</h1>
              <p className="text-[11px] font-mono text-slate-400">Namespace: /org/{slug}</p>
            </div>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            {errorMessage || "This deployment is set to Private. Enter the organization access passcode or sign in to continue."}
          </p>

          <form onSubmit={handleUnlockPrivate} className="space-y-3">
            <div>
              <label className="block text-[11px] font-mono text-slate-400 mb-1">
                Private Access Passcode
              </label>
              <div className="relative">
                <KeyRound className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="password"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter access passcode..."
                  className="w-full bg-slate-950 border border-slate-700 focus:border-indigo-500 pl-9 pr-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
            </div>

            {unlockError ? (
              <div className="p-2 bg-rose-950/50 border border-rose-800 text-[11px] font-mono text-rose-300">
                {unlockError}
              </div>
            ) : null}

            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={unlocking || !passcode.trim()}
                className="flex-1 py-2 bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white disabled:opacity-50"
              >
                {unlocking ? "Verifying..." : "Unlock Private Portal"}
              </button>
              <Link
                href="/sign-in"
                className="px-3 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono text-slate-200"
              >
                Member Sign In
              </Link>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Handle Lockdown state
  if (errorStatus === 423 || data?.status === "lockdown") {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-rose-600/80 p-6 shadow-2xl text-center space-y-4">
          <div className="w-12 h-12 bg-rose-500/20 text-rose-500 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-white uppercase tracking-wider">
            Tenant Under Emergency Lockdown
          </h1>
          <p className="text-xs text-slate-400">
            Access to organization module <span className="font-mono text-rose-300 font-bold">{slug}</span> has been temporarily isolated by the Cloud Administrator.
          </p>
          <div className="p-3 bg-slate-950 border border-slate-800 text-[11px] font-mono text-slate-400">
            Error Code: HTTP 423 Locked • Route Suspended
          </div>
        </div>
      </div>
    );
  }

  if (errorStatus === 503 || data?.status === "suspended") {
    const isUnpublished = errorMessage.toLowerCase().includes("unpublished");
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-amber-600/80 p-6 shadow-2xl text-center space-y-4">
          <div className="w-12 h-12 bg-amber-500/20 text-amber-500 flex items-center justify-center mx-auto">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <h1 className="text-lg font-bold text-white uppercase tracking-wider">
            {isUnpublished ? "App Not Currently Published" : "Organization Service Suspended"}
          </h1>
          <p className="text-xs text-slate-400">
            {isUnpublished
              ? `The deployment for '${slug}' is saved as a draft / unpublished by its administrator.`
              : `The service for '${slug}' is currently suspended. Please contact platform support.`}
          </p>
          <Link href="/apps" className="inline-block px-4 py-2 bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-200">
            Browse Published Apps
          </Link>
        </div>
      </div>
    );
  }

  if (errorStatus === 404) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 p-6 text-center space-y-4">
          <Building2 className="w-10 h-10 text-slate-500 mx-auto" />
          <h1 className="text-base font-bold text-white">Organization Not Found</h1>
          <p className="text-xs text-slate-400">
            No active route or organization registered for slug <span className="font-mono text-indigo-400">{slug}</span>.
          </p>
          <div className="flex items-center justify-center gap-2">
            <Link href="/apps" className="inline-block px-4 py-2 bg-indigo-600 text-xs font-semibold text-white">
              App Directory
            </Link>
            <Link href="/" className="inline-block px-4 py-2 bg-slate-800 text-xs font-semibold text-slate-200">
              Main Platform
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const displayHost = data?.customDomain || (data?.domain ? `${slug}.${data.domain}` : "");

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between font-sans">
      {/* Top Banner */}
      <header className="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur px-6 py-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-600/20 border border-indigo-500/30 text-indigo-400">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-white tracking-tight">
                {data?.name ?? slug.toUpperCase()}
              </h1>
              <span
                className={`text-[10px] font-mono uppercase px-1.5 py-0.5 border ${
                  data?.visibility === "private"
                    ? "bg-amber-500/10 text-amber-300 border-amber-500/30"
                    : "bg-indigo-500/10 text-indigo-300 border-indigo-500/30"
                }`}
              >
                {data?.visibility ?? "public"} • v{data?.version ?? 1}
              </span>
            </div>
            <span className="text-[11px] font-mono text-indigo-400">
              Isolated Tenant Node: {slug} {displayHost ? `• ${displayHost}` : ""}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <span className="w-1.5 h-1.5 bg-emerald-400" />
            Published Live
          </span>
          <Link href="/apps" className="text-slate-400 hover:text-white hidden sm:inline">
            Directory
          </Link>
        </div>
      </header>

      {/* Hero Welcome / Actions */}
      <main className="max-w-4xl mx-auto w-full px-4 py-12 space-y-8">
        <div className="text-center space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-indigo-950/60 border border-indigo-800/60 text-indigo-300 text-xs font-mono mb-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Dedicated Tenant Session & Data Isolation Active
          </div>
          <h2 className="text-3xl font-extrabold text-white tracking-tight">
            Welcome to {data?.name ?? slug}
          </h2>
          <p className="text-sm text-slate-400 max-w-xl mx-auto">
            {data?.description ||
              "This module runs on an isolated virtual routing namespace with automated Web Application Firewall (WAF) threat filtering and end-to-end encryption."}
          </p>
        </div>

        {/* Portal Entry Options */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Link
            href="/"
            className="p-6 bg-slate-900/80 border border-slate-800 hover:border-indigo-500/60 group transition-all"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="p-2.5 bg-indigo-500/10 text-indigo-400 group-hover:bg-indigo-600 group-hover:text-white transition-colors">
                <Server className="w-5 h-5" />
              </div>
              <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-white group-hover:translate-x-1 transition-all" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">
              Organization Operations Workspace
            </h3>
            <p className="text-xs text-slate-400">
              Access the operations console, ticketing, NOC monitoring, shift rosters, and team communications.
            </p>
          </Link>

          <Link
            href="/live-support"
            className="p-6 bg-slate-900/80 border border-slate-800 hover:border-emerald-500/60 group transition-all"
          >
            <div className="flex items-center justify-between mb-4">
              <div className="p-2.5 bg-emerald-500/10 text-emerald-400 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                <LifeBuoy className="w-5 h-5" />
              </div>
              <ArrowRight className="w-4 h-4 text-slate-500 group-hover:text-white group-hover:translate-x-1 transition-all" />
            </div>
            <h3 className="text-base font-bold text-white mb-1">
              Customer Live Support Portal
            </h3>
            <p className="text-xs text-slate-400">
              Direct customer assistance desk, ticket tracking, complaint submissions, and instant live chat.
            </p>
          </Link>
        </div>

        {/* Security & Route Info Card */}
        <div className="p-5 bg-slate-900/40 border border-slate-800 text-xs font-mono space-y-2">
          <div className="text-slate-400 font-semibold uppercase tracking-wider text-[11px] mb-2 flex items-center gap-2">
            <Radio className="w-3.5 h-3.5 text-indigo-400" />
            Routing, Custom Domain & Isolation Specs
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-slate-300">
            <div>
              <span className="text-slate-400 block text-[10px]">ORGANIZATION SLUG</span>
              <span className="text-white font-bold">{slug}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">LIVE ROUTE</span>
              <span className="text-indigo-400 font-bold">{data?.routeUrl}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">CUSTOM DOMAIN</span>
              <span className="text-emerald-400 font-bold flex items-center gap-1">
                {displayHost ? (
                  <>
                    <Globe2 className="w-3 h-3" />
                    {displayHost}
                    {data?.domainVerified ? <CheckCircle2 className="w-3 h-3 text-emerald-400" /> : null}
                  </>
                ) : (
                  "Default Subpath"
                )}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-[10px]">TARGET PORT / SSL</span>
              <span className="text-white font-bold">
                :{data?.targetPort} ({data?.sslStatus || "active"})
              </span>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800/80 py-4 px-6 text-center text-xs text-slate-400 font-mono">
        Multi-Tenant App Publishing Engine • {data?.name ?? slug}
      </footer>
    </div>
  );
}
