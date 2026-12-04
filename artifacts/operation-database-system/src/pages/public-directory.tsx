import React, { useState, useEffect, useCallback } from "react";
import { Link } from "wouter";
import {
  Globe2,
  Search,
  ExternalLink,
  ShieldCheck,
  Building2,
  Rocket,
  Lock,
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Layers,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

interface PublicAppEntry {
  id: number;
  slug: string;
  appTitle: string;
  appDescription: string;
  routeUrl: string;
  customDomain: string;
  domain: string;
  domainVerified: boolean;
  sslStatus: string;
  visibility: "public" | "private";
  version: number;
  deployedAt: string;
}

interface DirectoryResponse {
  ok: boolean;
  count: number;
  apps: PublicAppEntry[];
}

export default function PublicDirectory() {
  const [query, setQuery] = useState("");
  const [apps, setApps] = useState<PublicAppEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDirectory = useCallback(async (searchText: string) => {
    setLoading(true);
    setError(null);
    try {
      const qs = searchText.trim() ? `?q=${encodeURIComponent(searchText.trim())}` : "";
      const res = await apiFetch<DirectoryResponse>(`/public/apps/directory${qs}`);
      setApps(Array.isArray(res?.apps) ? res.apps : []);
    } catch (err: any) {
      setError(err?.message || "Failed to load public app directory.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    document.title = "Published Apps & Organization Directory | Digi-Touch";
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadDirectory(query);
    }, 180);
    return () => clearTimeout(timer);
  }, [query, loadDirectory]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-between font-sans">
      <div>
        <header className="border-b border-slate-800/80 bg-slate-900/70 backdrop-blur px-6 py-4">
          <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-indigo-600/20 border border-indigo-500/30 text-indigo-400">
                <Rocket className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-base font-bold text-white tracking-tight">
                  Published Apps & Organization Directory
                </h1>
                <p className="text-[11px] font-mono text-slate-400">
                  Publicly indexed deployments, company workspaces, and verified custom domains
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 text-xs">
              <Link
                href="/"
                className="px-3 py-1.5 bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-200 transition-colors"
              >
                Main Workspace
              </Link>
              <Link
                href="/portal"
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-semibold transition-colors"
              >
                Customer Portal
              </Link>
            </div>
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-4 sm:px-6 py-10 space-y-8">
          {/* Search Banner */}
          <section className="bg-slate-900/80 border border-slate-800 p-6 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold text-white flex items-center gap-2">
                  <Globe2 className="w-5 h-5 text-indigo-400" />
                  Discover Published Organization Portals
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  Search public apps by organization name, slug, or custom domain (`.com`, `.org`, `.net`). Private deployments stay unlisted.
                </p>
              </div>
              <div className="text-xs font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1.5 self-start">
                {apps.length} Public {apps.length === 1 ? "App" : "Apps"} Live
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search apps, slugs, or custom domains (e.g. digi-touch.com, alaris, org)..."
                  className="w-full bg-slate-950 border border-slate-700 focus:border-indigo-500 pl-9 pr-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadDirectory(query)}
                disabled={loading}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-mono text-white flex items-center justify-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin text-indigo-400" : ""}`} />
                Refresh
              </button>
            </div>
          </section>

          {error ? (
            <div className="p-4 bg-rose-950/40 border border-rose-800 text-xs text-rose-300 font-mono">
              {error}
            </div>
          ) : null}

          {/* Results Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="h-44 bg-slate-900/50 border border-slate-800 animate-pulse p-5" />
              ))}
            </div>
          ) : apps.length === 0 ? (
            <div className="p-12 bg-slate-900/60 border border-slate-800 text-center space-y-3">
              <Layers className="w-10 h-10 text-slate-600 mx-auto" />
              <h3 className="text-sm font-bold text-white">No Public Published Apps Found</h3>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                {query.trim()
                  ? `No public deployments matched "${query}".`
                  : "No public searchable organization portals have been published yet. Cloud Administrators can publish public or private apps from Server & Tenant Manager."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {apps.map((app) => {
                const domainTarget = app.customDomain
                  ? `https://${app.customDomain}`
                  : app.domain
                  ? `https://${app.slug}.${app.domain}`
                  : "";
                return (
                  <div
                    key={app.id}
                    className="bg-slate-900/80 border border-slate-800 hover:border-indigo-500/60 transition-all p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 bg-indigo-500/10 border border-indigo-500/20 text-indigo-400">
                            <Building2 className="w-4 h-4" />
                          </div>
                          <div>
                            <h3 className="text-sm font-bold text-white leading-tight">
                              {app.appTitle || app.slug}
                            </h3>
                            <span className="text-[11px] font-mono text-indigo-400">
                              /org/{app.slug}
                            </span>
                          </div>
                        </div>

                        <span className="text-[10px] font-mono px-2 py-0.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 uppercase">
                          v{app.version} Live
                        </span>
                      </div>

                      <p className="text-xs text-slate-400 line-clamp-2 min-h-[2rem]">
                        {app.appDescription || "Isolated organization portal with enterprise WAF protection."}
                      </p>

                      {(app.customDomain || app.domain) && (
                        <div className="p-2 bg-slate-950 border border-slate-800 flex items-center justify-between text-[11px] font-mono">
                          <span className="text-slate-300 truncate">
                            {app.customDomain || `${app.slug}.${app.domain}`}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 shrink-0 ml-2 ${
                              app.domainVerified ? "text-emerald-400" : "text-amber-400"
                            }`}
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            {app.domainVerified ? "SSL Active" : "DNS Pending"}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                      <Link
                        href={`/org/${app.slug}`}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-400 hover:text-indigo-300"
                      >
                        Open Portal <ArrowRight className="w-3.5 h-3.5" />
                      </Link>

                      {domainTarget ? (
                        <a
                          href={domainTarget}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400 hover:text-white"
                          title={`Visit ${domainTarget}`}
                        >
                          Domain <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono text-slate-500">
                          <ShieldCheck className="w-3 h-3 text-emerald-500" />
                          WAF Guarded
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>
      </div>

      <footer className="border-t border-slate-800/80 py-4 px-6 text-center text-xs text-slate-500 font-mono flex items-center justify-center gap-3">
        <span>Digi-Touch Multi-Domain Publishing Platform</span>
        <span>•</span>
        <span className="inline-flex items-center gap-1">
          <Lock className="w-3 h-3" /> Private apps are excluded from public indexing
        </span>
      </footer>
    </div>
  );
}
