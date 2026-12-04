// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Organization Settings — Resellable Multi-Tenant Enterprise Hub.
 * Organizes the 10 core settings categories from the mobile reference designs:
 * 1. Company Profile
 * 2. Branding & Appearance
 * 3. Email & Notifications
 * 4. Ticketing Configuration
 * 5. Generator & Code Rules
 * 6. Users & Organization (+ Multi-Company White-Labeling)
 * 7. Integrations
 * 8. Security & Permissions
 * 9. Regional Settings
 * 10. Documents & Templates
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Palette,
  Mail,
  Ticket,
  Hash,
  Users,
  Plug,
  ShieldCheck,
  Globe,
  FileText,
  Loader2,
  Check,
  RotateCcw,
  Save,
  ChevronRight,
  ExternalLink,
  Layers,
  Sparkles,
  Smartphone,
  Sliders,
  Upload,
  Trash2,
} from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { CreateCompanyWizard } from "@/components/create-company-wizard";
import { useCurrentMemberState } from "@/hooks/use-current-member";
import { StatusTag } from "@/design-system/primitives";
import {
  BRAND_COLOR_PRESETS,
  LOGO_FALLBACK_SVG,
  applyOrgBrandingToDocument,
  fileToResizedDataUrl,
  hexToHslTriplet,
  hslTripletToHex,
  resolveBrandLogo,
  resolveFavicon,
} from "@/lib/org-branding";

const SECTIONS = [
  { id: "profile", label: "Company Profile", icon: Building2, desc: "Name, logo, address, registration and contact details" },
  { id: "branding", label: "Branding & Appearance", icon: Palette, desc: "Colors, logos, login background, favicon and themes" },
  { id: "email", label: "Email & Notifications", icon: Mail, desc: "Email signatures, sender details and notification templates" },
  { id: "ticketing", label: "Ticketing Configuration", icon: Ticket, desc: "Ticket prefixes, SLA, categories and templates" },
  { id: "generator", label: "Generator & Code Rules", icon: Hash, desc: "DTI, DTO, DTT and other configurable generators" },
  { id: "users", label: "Users & Organization", icon: Users, desc: "Departments, teams, roles and company membership" },
  { id: "integrations", label: "Integrations", icon: Plug, desc: "Email, SMS, voice, network devices and external services" },
  { id: "security", label: "Security & Permissions", icon: ShieldCheck, desc: "Tenant isolation, access policies and audit logs" },
  { id: "regional", label: "Regional Settings", icon: Globe, desc: "Timezone, currency, language and date formats" },
  { id: "documents", label: "Documents & Templates", icon: FileText, desc: "Reports, PDFs, exports and company letterheads" },
];

export default function OrgSettingsPage() {
  const { member } = useCurrentMemberState();
  if (member?.role !== "superadmin") {
    return (
      <div className="p-8 text-center text-muted-foreground space-y-2">
        <h2 className="text-base font-bold text-foreground">Restricted Access</h2>
        <p className="text-xs">Organization settings are restricted to the Cloud Administrator only.</p>
      </div>
    );
  }
  const canEdit = true;
  return <Inner canEdit={canEdit} role={member?.role} />;
}

function Inner({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const [activeSection, setActiveSection] = useState("profile");
  const [f, setF] = useState<any>(null);
  const [saved, setSaved] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  const [selectedOrgId, setSelectedOrgId] = useState<number | null>(null);

  const orgSettingsQuery = useQuery({
    queryKey: ["org-settings"],
    queryFn: () => apiFetch<any>("/org-settings"),
  });

  const organizationsQuery = useQuery({
    queryKey: ["organizations"],
    queryFn: () => apiFetch<any>("/organizations"),
  });

  const cur = f ?? orgSettingsQuery.data;

  const saveMutation = useMutation({
    mutationFn: () => apiFetch<any>("/org-settings", { method: "PUT", body: JSON.stringify(cur) }),
    onSuccess: (data) => {
      setF(data);
      setSaved(true);
      applyOrgBrandingToDocument(data);
      void qc.invalidateQueries({ queryKey: ["org-settings"] });
      setTimeout(() => setSaved(false), 2500);
    },
  });

  const updateOrgWhiteLabel = useMutation({
    mutationFn: ({ id, body }: { id: number; body: any }) =>
      apiFetch<any>(`/organizations/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["organizations"] });
    },
  });

  if (orgSettingsQuery.isLoading || !cur) {
    return (
      <div className="flex min-h-[400px] items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="mr-2 animate-spin" size={18} />
        Loading Organization Settings…
      </div>
    );
  }

  const setField = (key: string, value: any) => {
    const next = { ...(cur || {}), [key]: value };
    setF(next);
    if (["companyName", "primaryColor", "faviconUrl", "logoUrl", "loginBackdrop"].includes(key)) {
      applyOrgBrandingToDocument(next);
    }
  };

  const handleAssetUpload = async (field: "logoUrl" | "faviconUrl", file?: File) => {
    if (!file) return;
    setUploadErr("");
    try {
      const dataUrl = await fileToResizedDataUrl(file, field === "faviconUrl" ? 64 : 256, "image/png");
      setField(field, dataUrl);
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : "Could not process image.");
    }
  };

  const orgsList = organizationsQuery.data?.organizations ?? [];
  const selectedOrg = orgsList.find((o: any) => o.id === selectedOrgId) || orgsList[0];

  return (
    <div className="min-h-[calc(100dvh-120px)] space-y-6">
      {/* Top Header */}
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-border/70 bg-card/85 p-6 shadow-sm backdrop-blur-md sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-[.22em] text-primary">
              Multi-Tenant Governance · 10 Sections
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">Organization Settings</h1>
          <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
            Company identity, branding, SLA, custom numbering, white-labeling, and security policies.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {f && (
            <button
              type="button"
              onClick={() => setF(null)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted"
            >
              <RotateCcw size={13} /> Revert
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              disabled={saveMutation.isPending || !f}
              onClick={() => saveMutation.mutate()}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-extrabold text-primary-foreground shadow-sm transition hover:brightness-110 disabled:opacity-50"
            >
              {saveMutation.isPending ? (
                <Loader2 size={14} className="animate-spin" />
              ) : saved ? (
                <Check size={14} />
              ) : (
                <Save size={14} />
              )}
              {saved ? "Saved" : "Save Settings"}
            </button>
          )}
        </div>
      </div>

      {saveMutation.isError && (
        <div className="rounded-2xl border border-destructive/20 bg-destructive/5 p-4 text-xs font-bold text-destructive">
          {(saveMutation.error as Error)?.message || "Could not save organization settings."}
        </div>
      )}

      {/* Main Layout: Left 10-Item Index + Right Panel */}
      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        {/* Left 10-Item Nav List (Faithful to mobile screenshot cards) */}
        <div className="space-y-2">
          <div className="rounded-2xl border border-border/80 bg-card/80 p-2 shadow-sm backdrop-blur-sm">
            <div className="px-3 py-2 text-[10px] font-black uppercase tracking-wider text-muted-foreground">
              Main Settings Categories
            </div>
            <div className="divide-y divide-border/60">
              {SECTIONS.map((sec, idx) => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setActiveSection(sec.id)}
                    className={`flex w-full items-start gap-3 rounded-xl p-3 text-left transition ${
                      active
                        ? "bg-primary/10 text-primary ring-1 ring-primary/20"
                        : "text-foreground hover:bg-muted/60"
                    }`}
                  >
                    <div
                      className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${
                        active
                          ? "border-primary/30 bg-primary/20 text-primary"
                          : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      <Icon size={16} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-black tracking-tight">
                          {idx + 1}. {sec.label}
                        </span>
                        <ChevronRight
                          size={14}
                          className={`transition ${active ? "translate-x-0.5 text-primary" : "text-muted-foreground/60"}`}
                        />
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-[11px] text-muted-foreground">
                        {sec.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-primary/20 bg-primary/[.03] p-4 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5 font-bold text-foreground">
              <Sparkles size={14} className="text-primary" /> Multi-Tenant Ready
            </div>
            <p className="mt-1 text-[11px] leading-relaxed">
              Settings saved here apply globally across the platform, while per-company white-labeling can be overridden for individual client organizations.
            </p>
          </div>
        </div>

        {/* Right Active Section Panel */}
        <div className="rounded-3xl border border-border/70 bg-card/90 p-6 shadow-sm backdrop-blur-md">
          {/* Section 1: Company Profile */}
          {activeSection === "profile" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">1. Company Profile</h2>
                <p className="text-xs text-muted-foreground">
                  Official identity, registration numbers, tax identifiers, and contact details.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Company Public Name *</label>
                  <input
                    type="text"
                    value={cur.companyName ?? ""}
                    onChange={(e) => setField("companyName", e.target.value)}
                    placeholder="Digi-Touch"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Brand name shown across the portal and app headers.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Legal Entity Name</label>
                  <input
                    type="text"
                    value={cur.legalName ?? ""}
                    onChange={(e) => setField("legalName", e.target.value)}
                    placeholder="Digi-Touch Global Telecom Technologies Ltd."
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Registered commercial enterprise title.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Registration / CIN / CR Number</label>
                  <input
                    type="text"
                    value={cur.registrationNumber ?? ""}
                    onChange={(e) => setField("registrationNumber", e.target.value)}
                    placeholder="REG-947455-NOC"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Tax / NTN / VAT ID</label>
                  <input
                    type="text"
                    value={cur.taxId ?? ""}
                    onChange={(e) => setField("taxId", e.target.value)}
                    placeholder="TAX-PK-2026-DT"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Primary Contact Phone</label>
                  <input
                    type="text"
                    value={cur.contactPhone ?? ""}
                    onChange={(e) => setField("contactPhone", e.target.value)}
                    placeholder="+1 (800) 555-DIGI"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Support & Inbound Email</label>
                  <input
                    type="email"
                    value={cur.supportEmail ?? ""}
                    onChange={(e) => setField("supportEmail", e.target.value)}
                    placeholder="support@digitouch.telecom"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold text-foreground">Official Physical Address</label>
                  <input
                    type="text"
                    value={cur.address ?? ""}
                    onChange={(e) => setField("address", e.target.value)}
                    placeholder="Telecom Hub, Commercial Center, Phase 8"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold text-foreground">Website URL</label>
                  <input
                    type="url"
                    value={cur.websiteUrl ?? ""}
                    onChange={(e) => setField("websiteUrl", e.target.value)}
                    placeholder="https://digitouch.telecom"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Section 2: Branding & Appearance */}
          {activeSection === "branding" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">2. Branding & Appearance</h2>
                <p className="text-xs text-muted-foreground">
                  Upload your organization logo and favicon, choose primary colors, login backdrop, and default theme.
                </p>
              </div>

              {uploadErr && (
                <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-bold text-destructive">
                  {uploadErr}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2 rounded-2xl border border-border bg-background/70 p-4">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-3">
                      <img
                        src={resolveBrandLogo(cur.logoUrl)}
                        alt="Organization logo preview"
                        onError={(e) => { (e.currentTarget as HTMLImageElement).src = LOGO_FALLBACK_SVG; }}
                        className="h-14 w-14 rounded-2xl border border-border bg-card object-cover shadow-sm"
                      />
                      <div>
                        <p className="text-xs font-extrabold text-foreground">Company Logo</p>
                        <p className="text-[11px] text-muted-foreground">
                          Displayed in sidebar, sign-in pages, portals, and board reports.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground shadow-sm hover:brightness-110">
                        <Upload size={13} /> Upload Logo
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          className="sr-only"
                          onChange={(e) => {
                            void handleAssetUpload("logoUrl", e.target.files?.[0]);
                            e.currentTarget.value = "";
                          }}
                        />
                      </label>
                      {cur.logoUrl && (
                        <button
                          type="button"
                          onClick={() => setField("logoUrl", "")}
                          className="inline-flex items-center gap-1 rounded-xl border border-border px-3 py-2 text-xs font-bold text-muted-foreground hover:bg-muted"
                        >
                          <Trash2 size={13} /> Reset default
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1 pt-2">
                    <label className="text-[11px] font-bold text-muted-foreground">Or paste Logo URL</label>
                    <input
                      type="text"
                      value={cur.logoUrl ?? ""}
                      onChange={(e) => setField("logoUrl", e.target.value)}
                      placeholder="/digi-touch-logo.jpg or https://yourcompany.com/logo.png"
                      className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div className="space-y-2 rounded-2xl border border-border bg-background/70 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <img
                        src={resolveFavicon(cur.faviconUrl)}
                        alt="Favicon preview"
                        onError={(e) => { (e.currentTarget as HTMLImageElement).src = LOGO_FALLBACK_SVG; }}
                        className="h-10 w-10 rounded-xl border border-border bg-card object-contain p-1"
                      />
                      <div>
                        <p className="text-xs font-extrabold text-foreground">Browser Favicon</p>
                        <p className="text-[11px] text-muted-foreground">64x64 PNG or SVG icon</p>
                      </div>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-[11px] font-bold hover:bg-muted">
                      <Upload size={12} /> Upload
                      <input
                        type="file"
                        accept="image/png,image/svg+xml,image/x-icon,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          void handleAssetUpload("faviconUrl", e.target.files?.[0]);
                          e.currentTarget.value = "";
                        }}
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={cur.faviconUrl ?? ""}
                    onChange={(e) => setField("faviconUrl", e.target.value)}
                    placeholder="/favicon.svg"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-2 rounded-2xl border border-border bg-background/70 p-4">
                  <label className="text-xs font-extrabold text-foreground">Default Workspace Theme</label>
                  <select
                    value={cur.themePreset ?? "system"}
                    onChange={(e) => setField("themePreset", e.target.value)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
                  >
                    <option value="system">Follow Device / System</option>
                    <option value="dark">Enterprise Dark Mode</option>
                    <option value="light">Crisp Light Mode</option>
                  </select>
                  <label className="block pt-1 text-xs font-extrabold text-foreground">Login Screen Backdrop Style</label>
                  <select
                    value={cur.loginBackdrop ?? "circuit"}
                    onChange={(e) => setField("loginBackdrop", e.target.value)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
                  >
                    <option value="circuit">Telecom Circuit & Nodes</option>
                    <option value="minimal-dark">Minimal Dark Gradient</option>
                    <option value="aurora">Soft Operations Glow</option>
                    <option value="telecom-grid">High-Density Matrix</option>
                  </select>
                </div>

                <div className="space-y-2 sm:col-span-2 rounded-2xl border border-border bg-background/70 p-4">
                  <label className="text-xs font-extrabold text-foreground">Primary Brand Color</label>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="color"
                      aria-label="Pick brand color"
                      value={hslTripletToHex(cur.primaryColor)}
                      onChange={(e) => setField("primaryColor", hexToHslTriplet(e.target.value))}
                      className="h-9 w-11 cursor-pointer rounded-xl border border-border bg-background p-0.5"
                    />
                    <input
                      type="text"
                      value={cur.primaryColor ?? ""}
                      onChange={(e) => setField("primaryColor", e.target.value)}
                      placeholder="174 70% 32%"
                      className="w-44 rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs font-medium outline-none focus:border-primary"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {BRAND_COLOR_PRESETS.map((preset) => {
                        const selected = (cur.primaryColor || "174 70% 32%") === preset.hsl;
                        return (
                          <button
                            key={preset.hsl}
                            type="button"
                            onClick={() => setField("primaryColor", preset.hsl)}
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                              selected ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted"
                            }`}
                          >
                            <span className="h-3 w-3 rounded-full border border-black/15" style={{ background: preset.hex }} />
                            {preset.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <p className="text-[10px] text-muted-foreground">HSL triplet format (e.g. 174 70% 32%). Applied live across buttons, tabs, rings, and portal headers.</p>
                </div>
              </div>
            </div>
          )}

          {/* Section 3: Email & Notifications */}
          {activeSection === "email" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">3. Email & Notifications</h2>
                <p className="text-xs text-muted-foreground">
                  Automated notification sender details, outbound templates, and email signatures.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Sender Display Name</label>
                  <input
                    type="text"
                    value={cur.senderName ?? ""}
                    onChange={(e) => setField("senderName", e.target.value)}
                    placeholder="Digi-Touch Support Desk"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Sender Email Address</label>
                  <input
                    type="email"
                    value={cur.senderEmail ?? ""}
                    onChange={(e) => setField("senderEmail", e.target.value)}
                    placeholder="support@digitouch.telecom"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold text-foreground">Global Outbound Email Signature</label>
                  <textarea
                    rows={4}
                    value={cur.emailSignature ?? ""}
                    onChange={(e) => setField("emailSignature", e.target.value)}
                    placeholder={"Thanks,\nDigi-Touch Operations Team"}
                    className="w-full rounded-xl border border-input bg-background p-3 font-mono text-xs outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Appended to automated ticket responses, SLA warnings, and applicant receipts.</p>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold text-foreground">Notification Header Template</label>
                  <input
                    type="text"
                    value={cur.notificationTemplates ?? ""}
                    onChange={(e) => setField("notificationTemplates", e.target.value)}
                    placeholder="[URGENT NOC ALERT] {subject} - Ref: {ref}"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Section 4: Ticketing Configuration */}
          {activeSection === "ticketing" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">4. Ticketing Configuration</h2>
                <p className="text-xs text-muted-foreground">
                  Ticket prefixes, SLA resolution deadlines, categories, and escalation defaults.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Default Ticket Reference Prefix</label>
                  <input
                    type="text"
                    value={cur.ticketPrefix ?? "DTT"}
                    onChange={(e) => setField("ticketPrefix", e.target.value)}
                    placeholder="DTT"
                    maxLength={8}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs font-black uppercase outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Makes ticket references look like {cur.ticketPrefix || "DTT"}-104829.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Standard SLA Deadline (Hours)</label>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    value={cur.defaultSlaHours ?? 4}
                    onChange={(e) => setField("defaultSlaHours", Number(e.target.value))}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Standard resolution deadline before SLA breach.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Critical / P1 SLA Deadline (Hours)</label>
                  <input
                    type="number"
                    min={1}
                    max={48}
                    value={cur.criticalSlaHours ?? 1}
                    onChange={(e) => setField("criticalSlaHours", Number(e.target.value))}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Immediate escalation threshold for P1 network emergencies.</p>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold text-foreground">Ticket Categories (Comma Separated)</label>
                  <input
                    type="text"
                    value={cur.ticketCategories ?? ""}
                    onChange={(e) => setField("ticketCategories", e.target.value)}
                    placeholder="Network, Routing, Margin Drop, Alaris Switch, Hardware, Billing"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Section 5: Generator & Code Rules */}
          {activeSection === "generator" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">5. Generator & Code Rules</h2>
                <p className="text-xs text-muted-foreground">
                  Configurable identity generators for internal incident codes, traffic jobs, and ticket registers.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">DTI Incident Prefix</label>
                  <input
                    type="text"
                    value={cur.dtiPrefix ?? "DTI"}
                    onChange={(e) => setField("dtiPrefix", e.target.value)}
                    placeholder="DTI"
                    maxLength={8}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs font-bold uppercase outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Preview: {cur.dtiPrefix || "DTI"}-002841</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">DTO Operations Prefix</label>
                  <input
                    type="text"
                    value={cur.dtoPrefix ?? "DTO"}
                    onChange={(e) => setField("dtoPrefix", e.target.value)}
                    placeholder="DTO"
                    maxLength={8}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs font-bold uppercase outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Preview: {cur.dtoPrefix || "DTO"}-004912</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">DTT Ticket Prefix</label>
                  <input
                    type="text"
                    value={cur.dttPrefix ?? "DTT"}
                    onChange={(e) => setField("dttPrefix", e.target.value)}
                    placeholder="DTT"
                    maxLength={8}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 font-mono text-xs font-bold uppercase outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Preview: {cur.dttPrefix || "DTT"}-008215</p>
                </div>

                <div className="space-y-1.5 sm:col-span-3">
                  <label className="text-xs font-bold text-foreground">Numeric Zero-Padding Length</label>
                  <input
                    type="number"
                    min={4}
                    max={10}
                    value={cur.generatorPadding ?? 6}
                    onChange={(e) => setField("generatorPadding", Number(e.target.value))}
                    className="w-full sm:w-48 rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Sets padding digits (e.g. 6 digits gives -000001).</p>
                </div>
              </div>
            </div>
          )}

          {/* Section 6: Users & Organization + Multi-Company White-Labeling */}
          {activeSection === "users" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">6. Users & Organization</h2>
                <p className="text-xs text-muted-foreground">
                  Departments, role assignments, corporate domain restrictions, and Multi-Company White-Label settings.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Default Sign-In Role</label>
                  <select
                    value={cur.defaultRole ?? "member"}
                    onChange={(e) => setField("defaultRole", e.target.value)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
                  >
                    <option value="member">NOC Agent (L1 Junior)</option>
                    <option value="admin">Operations Manager</option>
                    <option value="hr_manager">HR Manager</option>
                    <option value="finance_manager">Finance Manager</option>
                  </select>
                  <p className="text-[10px] text-muted-foreground">Role assigned on initial sign-up before Cloud Admin promotion.</p>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Allowed Corporate Domains</label>
                  <input
                    type="text"
                    value={cur.allowedDomains ?? ""}
                    onChange={(e) => setField("allowedDomains", e.target.value)}
                    placeholder="digitouch.telecom, zeshantech.com"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* Create New Company + Clean Template Seed + Deploy Pipeline Wizard */}
              <div className="mt-6">
                <CreateCompanyWizard />
              </div>

              {/* Multi-Company White-Labeling Sub-Panel (From User Screenshot 4) */}
              <div className="mt-8 rounded-2xl border border-primary/20 bg-primary/[.02] p-5">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-primary">
                      White-Label Engine
                    </span>
                    <h3 className="text-base font-extrabold tracking-tight">
                      Multi-Company Custom White-Labeling
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Configure custom domains, company-specific logins, email domains, and module toggles per tenant.
                    </p>
                  </div>

                  {orgsList.length > 0 && (
                    <select
                      value={selectedOrg?.id ?? ""}
                      onChange={(e) => setSelectedOrgId(Number(e.target.value))}
                      className="rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
                    >
                      {orgsList.map((o: any) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.domain || "no domain"})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {selectedOrg ? (
                  <div className="mt-5 space-y-4 rounded-xl border border-border bg-background/80 p-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-foreground">Custom Domain</label>
                        <input
                          type="text"
                          value={selectedOrg.customDomain || ""}
                          onChange={(e) =>
                            updateOrgWhiteLabel.mutate({
                              id: selectedOrg.id,
                              body: { customDomain: e.target.value },
                            })
                          }
                          placeholder="portal.company.com"
                          className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-mono outline-none focus:border-primary"
                        />
                        <p className="text-[10px] text-muted-foreground">Dedicated custom domain for this customer company.</p>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-foreground">Company-Specific Login Identity</label>
                        <input
                          type="text"
                          value={selectedOrg.loginIdentity || ""}
                          onChange={(e) =>
                            updateOrgWhiteLabel.mutate({
                              id: selectedOrg.id,
                              body: { loginIdentity: e.target.value },
                            })
                          }
                          placeholder="Acme Partner Portal"
                          className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-xs outline-none focus:border-primary"
                        />
                        <p className="text-[10px] text-muted-foreground">Branded login identity shown on the client portal.</p>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-foreground">Custom Email Domain</label>
                        <input
                          type="text"
                          value={selectedOrg.customEmailDomain || ""}
                          onChange={(e) =>
                            updateOrgWhiteLabel.mutate({
                              id: selectedOrg.id,
                              body: { customEmailDomain: e.target.value },
                            })
                          }
                          placeholder="support@company.com"
                          className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-mono outline-none focus:border-primary"
                        />
                        <p className="text-[10px] text-muted-foreground">Sender domain used for tickets from this company.</p>
                      </div>

                      <div className="space-y-1">
                        <label className="text-xs font-bold text-foreground">Company-Specific Numbering Prefix</label>
                        <input
                          type="text"
                          value={selectedOrg.numberingPrefix || ""}
                          onChange={(e) =>
                            updateOrgWhiteLabel.mutate({
                              id: selectedOrg.id,
                              body: { numberingPrefix: e.target.value },
                            })
                          }
                          placeholder="ACME-"
                          maxLength={10}
                          className="w-full rounded-lg border border-input bg-background px-3 py-1.5 text-xs font-mono font-bold uppercase outline-none focus:border-primary"
                        />
                        <p className="text-[10px] text-muted-foreground">Prefix for tickets and reports generated for this company.</p>
                      </div>
                    </div>

                    <div className="pt-2">
                      <p className="text-xs font-bold text-foreground">Feature Enable / Disable (Required Modules)</p>
                      <div className="mt-2 flex flex-wrap gap-3">
                        {["alaris", "noc", "support", "hr", "finance"].map((mod) => {
                          const active = selectedOrg.enabledModules?.[mod] !== false;
                          return (
                            <label key={mod} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs font-bold hover:bg-muted">
                              <input
                                type="checkbox"
                                checked={active}
                                onChange={(e) => {
                                  const next = { ...(selectedOrg.enabledModules || {}), [mod]: e.target.checked };
                                  updateOrgWhiteLabel.mutate({ id: selectedOrg.id, body: { enabledModules: next } });
                                }}
                              />
                              <span className="capitalize">{mod === "noc" ? "NOC Operations" : mod === "alaris" ? "Alaris Telecom" : mod}</span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 text-xs text-muted-foreground">No customer organizations found yet. Create an organization to configure custom domain and white-label overrides.</p>
                )}
              </div>
            </div>
          )}

          {/* Section 7: Integrations */}
          {activeSection === "integrations" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">7. Integrations</h2>
                <p className="text-xs text-muted-foreground">
                  Email, SMS-SMPP gateways, Alaris telecom switch, network hardware SNMP, and outbound webhooks.
                </p>
              </div>

              <div className="space-y-4">
                <div className="rounded-2xl border border-border bg-background p-4">
                  <h3 className="text-xs font-extrabold uppercase tracking-wide text-foreground">Active Connectors Catalog</h3>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {[
                      { name: "Email (IMAP / SMTP)", desc: "Synchronizes customer inbox & auto-tickets", state: "Active" },
                      { name: "SMS-SMPP Gateway", desc: "Messaging Assurance & DLR receipt tracking", state: "Connected" },
                      { name: "Alaris Labs Switch", desc: "Live Traffic CDR & margin rate sheets", state: "Active" },
                      { name: "Network Guard SNMP", desc: "Hardware ICMP/SNMP probes & BGP flap alerts", state: "Monitoring" },
                    ].map((c) => (
                      <div key={c.name} className="flex items-start justify-between gap-2 rounded-xl border border-border/70 p-3">
                        <div>
                          <p className="text-xs font-extrabold">{c.name}</p>
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{c.desc}</p>
                        </div>
                        <StatusTag tone="success" dot>
                          {c.state}
                        </StatusTag>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Outbound Alert Webhook URL</label>
                  <input
                    type="url"
                    value={cur.webhookUrl ?? ""}
                    onChange={(e) => setField("webhookUrl", e.target.value)}
                    placeholder="https://hooks.slack.com/services/..."
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Real-time webhook notification for critical SLA breaches and BGP flap alerts.</p>
                </div>
              </div>
            </div>
          )}

          {/* Section 8: Security & Permissions */}
          {activeSection === "security" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">8. Security & Permissions</h2>
                <p className="text-xs text-muted-foreground">
                  Tenant isolation, access controls, IP guard shield, and session security.
                </p>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-2xl border border-border bg-background p-4">
                  <div>
                    <p className="text-xs font-bold text-foreground">Strict Tenant Isolation</p>
                    <p className="text-[11px] text-muted-foreground">
                      Prevents cross-tenant ticket inspection; users only access data matching their company domain or assignments.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={cur.tenantIsolation !== false}
                    onChange={(e) => setField("tenantIsolation", e.target.checked)}
                    className="h-4 w-4"
                  />
                </div>

                <div className="flex items-center justify-between rounded-2xl border border-border bg-background p-4">
                  <div>
                    <p className="text-xs font-bold text-foreground">IP Guard & Blocklist Shield</p>
                    <p className="text-[11px] text-muted-foreground">
                      Automatically blocks suspicious connection spikes and malicious telemetry IPs.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={cur.ipGuardActive !== false}
                    onChange={(e) => setField("ipGuardActive", e.target.checked)}
                    className="h-4 w-4"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Session Timeout (Minutes)</label>
                  <input
                    type="number"
                    min={15}
                    max={10080}
                    value={cur.sessionTimeoutMinutes ?? 480}
                    onChange={(e) => setField("sessionTimeoutMinutes", Number(e.target.value))}
                    className="w-full sm:w-48 rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Section 9: Regional Settings */}
          {activeSection === "regional" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">9. Regional Settings</h2>
                <p className="text-xs text-muted-foreground">
                  Timezone, operating currency, interface language, and date format conventions.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Default Timezone</label>
                  <select
                    value={cur.timezone ?? "Asia/Karachi"}
                    onChange={(e) => setField("timezone", e.target.value)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
                  >
                    <option value="Asia/Karachi">Asia/Karachi (PKT +05:00)</option>
                    <option value="UTC">UTC (Universal Coordinated Time)</option>
                    <option value="Asia/Dubai">Asia/Dubai (GST +04:00)</option>
                    <option value="Europe/London">Europe/London (GMT/BST)</option>
                    <option value="America/New_York">America/New_York (EST/EDT)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Base Currency</label>
                  <select
                    value={cur.currency ?? "PKR"}
                    onChange={(e) => setField("currency", e.target.value)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
                  >
                    <option value="PKR">PKR (Pakistani Rupee)</option>
                    <option value="USD">USD (US Dollar)</option>
                    <option value="EUR">EUR (Euro)</option>
                    <option value="AED">AED (UAE Dirham)</option>
                    <option value="GBP">GBP (British Pound)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">System Language</label>
                  <select
                    value={cur.language ?? "English"}
                    onChange={(e) => setField("language", e.target.value)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
                  >
                    <option value="English">English</option>
                    <option value="Urdu">Urdu (اردو)</option>
                    <option value="Arabic">Arabic (العربية)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Date Format</label>
                  <select
                    value={cur.dateFormat ?? "YYYY-MM-DD"}
                    onChange={(e) => setField("dateFormat", e.target.value)}
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
                  >
                    <option value="YYYY-MM-DD">YYYY-MM-DD (2026-11-30)</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY (30/11/2026)</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY (11/30/2026)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Section 10: Documents & Templates */}
          {activeSection === "documents" && (
            <div className="space-y-6">
              <div className="border-b border-border/70 pb-4">
                <h2 className="text-lg font-black tracking-tight">10. Documents & Templates</h2>
                <p className="text-xs text-muted-foreground">
                  PDF incident reports, Excel exports, and company letterhead formatting.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold text-foreground">Report Header Letterhead</label>
                  <input
                    type="text"
                    value={cur.reportLetterhead ?? ""}
                    onChange={(e) => setField("reportLetterhead", e.target.value)}
                    placeholder="DIGI-TOUCH OPERATIONS & TELECOM NOC"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-bold outline-none focus:border-primary"
                  />
                  <p className="text-[10px] text-muted-foreground">Rendered at the top of exported PDF reports and shift handovers.</p>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="text-xs font-bold text-foreground">Official Footer Disclaimer</label>
                  <input
                    type="text"
                    value={cur.reportFooter ?? ""}
                    onChange={(e) => setField("reportFooter", e.target.value)}
                    placeholder="CONFIDENTIAL & PROPRIETARY — DIGI-TOUCH ENTERPRISE"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-foreground">Export Watermark Text</label>
                  <input
                    type="text"
                    value={cur.exportWatermark ?? ""}
                    onChange={(e) => setField("exportWatermark", e.target.value)}
                    placeholder="DIGI-TOUCH NOC"
                    className="w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-medium outline-none focus:border-primary"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
