// @ts-nocheck -- loosely typed API payloads
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, Loader2, RotateCcw, Server, ShieldAlert, Sparkles } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
}

export function ModeBadge({ mode }: { mode?: string | null }) {
  const isReal = mode === "real" || mode === "Real";
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider ${
        isReal
          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
      }`}
    >
      {isReal ? "Real" : "Simulated"}
    </span>
  );
}

export function CreateCompanyWizard({
  defaultMode = "simulated",
  onCreated,
}: {
  defaultMode?: "simulated" | "real";
  onCreated?: (tenantId: number) => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [plan, setPlan] = useState<"starter" | "growth" | "enterprise">("starter");
  const [adminEmail, setAdminEmail] = useState("");
  const [executionMode, setExecutionMode] = useState<"simulated" | "real">(defaultMode);
  const [domain, setDomain] = useState("");
  const [result, setResult] = useState<any>(null);
  const [errMsg, setErrMsg] = useState("");

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<any>("/infra/companies", {
        method: "POST",
        body: JSON.stringify({
          name,
          slug,
          plan,
          adminEmail,
          template: "clean",
          executionMode,
          ...(domain.trim() ? { domain: domain.trim() } : {}),
        }),
      }),
    onSuccess: (data) => {
      setErrMsg("");
      setResult(data);
      void qc.invalidateQueries({ queryKey: ["infra-overview"] });
      void qc.invalidateQueries({ queryKey: ["organizations"] });
      if (data?.tenant?.tenant?.id && onCreated) {
        onCreated(data.tenant.tenant.id);
      }
    },
    onError: (err: any) => {
      setErrMsg(err?.message || "Failed to provision company");
    },
  });

  return (
    <div className="rounded-2xl border border-primary/25 bg-card p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/60 pb-3">
        <div>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
            <Sparkles size={12} /> Cloud-Admin Company Provisioning
          </span>
          <h3 className="text-base font-black tracking-tight mt-0.5">Create New Company &amp; Tenant Server</h3>
          <p className="text-xs text-muted-foreground">
            Seeds isolated NOC roles/levels/designations from the clean template and runs the firewall → server → health → route deploy pipeline without altering the default live tenant.
          </p>
        </div>
        <ModeBadge mode={executionMode} />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label className="text-xs font-bold text-foreground">Company Name</label>
          <input
            type="text"
            value={name}
            onChange={(e) => {
              const v = e.target.value;
              setName(v);
              if (!slugEdited) setSlug(slugify(v));
            }}
            placeholder="e.g. Acme Carrier Ltd"
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-foreground">Tenant Slug (subdomain)</label>
          <input
            type="text"
            value={slug}
            onChange={(e) => {
              setSlugEdited(true);
              setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
            }}
            placeholder="acme-carrier"
            className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs font-bold outline-none focus:border-primary"
          />
          <p className="text-[10px] text-muted-foreground">
            Route preview: https://{slug || "slug"}.{domain.trim() || "tenants.digitouch.local"}
          </p>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-foreground">Plan &amp; Resource Limits</label>
          <select
            value={plan}
            onChange={(e) => setPlan(e.target.value as any)}
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
          >
            <option value="starter">Starter — 0.5 vCPU · 512 MB RAM · 10 GB</option>
            <option value="growth">Growth — 1.0 vCPU · 1024 MB RAM · 25 GB</option>
            <option value="enterprise">Enterprise — 2.0 vCPU · 2048 MB RAM · 50 GB</option>
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-foreground">Company Admin Email</label>
          <input
            type="email"
            value={adminEmail}
            onChange={(e) => setAdminEmail(e.target.value)}
            placeholder="admin@acmecarrier.com"
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-foreground">Template</label>
          <input
            type="text"
            readOnly
            value="Clean Enterprise Template (Tenant-Scoped Roles, Levels, Designations)"
            className="w-full rounded-xl border border-input bg-muted/50 px-3 py-2 text-xs text-muted-foreground"
          />
        </div>

        <div className="space-y-1">
          <label className="text-xs font-bold text-foreground">Execution Mode</label>
          <div className="flex gap-2">
            {(["simulated", "real"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setExecutionMode(m)}
                className={`flex-1 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  executionMode === m
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-input bg-background text-muted-foreground hover:bg-muted"
                }`}
              >
                {m === "simulated" ? "Simulated (Dry-Run)" : "Real (Host Agent)"}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1 sm:col-span-2">
          <label className="text-xs font-bold text-foreground">Custom Base Domain (optional)</label>
          <input
            type="text"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="Leave blank to use configured INFRA_BASE_DOMAIN"
            className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs outline-none focus:border-primary"
          />
        </div>
      </div>

      {errMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">
          <ShieldAlert size={14} /> {errMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="text-[11px] text-muted-foreground">
          Default live Digi-Touch tenant remains untouched and protected.
        </span>
        <button
          type="button"
          disabled={createMut.isPending || !name.trim() || !slug.trim() || !adminEmail.trim()}
          onClick={() => createMut.mutate()}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm hover:opacity-90 disabled:opacity-50"
        >
          {createMut.isPending ? <Loader2 size={14} className="animate-spin" /> : <Building2 size={14} />}
          Create Company &amp; Run Deploy Pipeline
        </button>
      </div>

      {result?.deployment && (
        <div className="rounded-xl border border-border bg-muted/30 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold">
              {result.ok ? (
                <CheckCircle2 size={15} className="text-emerald-600" />
              ) : (
                <RotateCcw size={15} className="text-amber-600" />
              )}
              <span>
                Pipeline {result.deployment.state === "active" ? "Active" : result.deployment.state} —{" "}
                {result.tenant?.tenant?.routeUrl}
              </span>
            </div>
            <ModeBadge mode={result.deployment.mode} />
          </div>
          <div className="grid gap-1.5 sm:grid-cols-3">
            {(result.deployment.steps ?? []).map((s: any, idx: number) => (
              <div key={`${s.step}-${idx}`} className="rounded-lg border border-border/70 bg-background px-2.5 py-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-1 font-bold">
                  <span>{s.label}</span>
                  <span
                    className={
                      s.status === "passed"
                        ? "text-emerald-600"
                        : s.status === "failed"
                        ? "text-destructive"
                        : "text-amber-600"
                    }
                  >
                    {s.status}
                  </span>
                </div>
                <p className="text-[10px] text-muted-foreground truncate" title={s.detail}>
                  {s.detail}
                </p>
              </div>
            ))}
          </div>
          {result.seeded && (
            <p className="text-[10px] text-muted-foreground">
              Seeded tenant-scoped NOC levels ({result.seeded.levelsCount}), designations ({result.seeded.designationsCount}), default team, and company admin record.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
