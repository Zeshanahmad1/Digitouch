// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Organization Settings — Phase 2 of making this app resellable to other companies.
 * Cloud Administrator only (enforced by the API too; this page just won't load for anyone else).
 * Everything here is this deployment's own identity: whoever gets handed a fresh copy of this
 * app for their own company fills this in once, and the company name, ticket-reference prefix,
 * e-mail signature and brand color show up everywhere automatically — no code changes needed.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { useCurrentMemberState } from "@/hooks/use-current-member";

const Err = ({ m }: any) => (m?.error ? <p className="tk-error" role="alert">{m.error?.message || "That did not work."}</p> : null);

export default function OrgSettingsPage() {
  const { member } = useCurrentMemberState();
  if (member?.role !== "superadmin") return null;
  return <Inner />;
}

function Inner() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["org-settings"], queryFn: () => apiFetch<any>("/org-settings") });
  const [f, setF] = useState<any>(null);
  const cur = f ?? q.data;
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => apiFetch<any>("/org-settings", { method: "PUT", body: JSON.stringify(cur) }),
    onSuccess: (data) => { setF(data); setSaved(true); qc.invalidateQueries({ queryKey: ["org-settings"] }); setTimeout(() => setSaved(false), 2500); },
  });

  if (q.isLoading || !cur) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <p className="tk-error" role="alert">Organization settings could not be loaded.</p>;

  const field = (k: string, label: string, opts: { hint?: string; placeholder?: string; type?: string } = {}) => (
    <label className="fx-field">
      <span className="fx-label">{label}</span>
      <input type={opts.type ?? "text"} value={cur[k] ?? ""} placeholder={opts.placeholder} onChange={(e) => setF({ ...cur, [k]: e.target.value })} />
      {opts.hint && <span className="tk-muted" style={{ fontSize: 12 }}>{opts.hint}</span>}
    </label>
  );

  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <div>
        <h1 className="tk-title" style={{ margin: 0 }}>Organization Settings</h1>
        <div className="tk-muted" style={{ fontSize: 12 }}>
          This deployment's own identity — company name, support e-mail, ticket-reference prefix, e-mail signature and brand color.
          Change these if this copy of the app is being set up for a different company. Everything below falls back to Digi-Touch's
          current look until you save something here.
        </div>
      </div>

      <div className="fx-section">
        <div className="fx-section-head"><div><h3 className="fx-title">Identity</h3><p className="fx-sub">Shown across the app and in outgoing e-mails.</p></div></div>
        <div className="fx-grid">
          {field("companyName", "Company name", { placeholder: "Digi-Touch" })}
          {field("supportEmail", "Support / notification e-mail", { placeholder: "support@yourcompany.com" })}
          {field("ticketPrefix", "Ticket reference prefix", { hint: 'Example: "DTT" makes ticket numbers look like DTT-123456.', placeholder: "DTT" })}
          {field("logoUrl", "Logo URL", { hint: "A full https:// link to an image.", placeholder: "https://yourcompany.com/logo.png" })}
        </div>
      </div>

      <div className="fx-section">
        <div className="fx-section-head"><div><h3 className="fx-title">Brand color</h3><p className="fx-sub">An HSL triplet — hue, saturation%, lightness% — the same format the app's theme already uses.</p></div></div>
        <div className="fx-grid">
          <label className="fx-field">
            <span className="fx-label">Primary color (H S% L%)</span>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input type="text" value={cur.primaryColor ?? ""} placeholder="174 70% 32%" onChange={(e) => setF({ ...cur, primaryColor: e.target.value })} />
              <span aria-hidden style={{ width: 28, height: 28, borderRadius: 6, border: "1px solid var(--border)", background: `hsl(${cur.primaryColor || "174 70% 32%"})`, flexShrink: 0 }} />
            </div>
          </label>
        </div>
      </div>

      <div className="fx-section">
        <div className="fx-section-head"><div><h3 className="fx-title">E-mail signature</h3><p className="fx-sub">Appended to the bottom of outgoing e-mails (receipts, notifications, applicant replies).</p></div></div>
        <label className="fx-field">
          <textarea rows={4} value={cur.emailSignature ?? ""} placeholder={"Thanks,\nYour Company Team"} onChange={(e) => setF({ ...cur, emailSignature: e.target.value })} />
        </label>
      </div>

      <div className="fx-actions">
        <button type="button" className="fx-btn primary" disabled={save.isPending || !f} onClick={() => save.mutate()}>{save.isPending ? "Saving…" : "Save settings"}</button>
        {saved && <span className="tk-muted" role="status" style={{ fontSize: 12 }}>Saved.</span>}
      </div>
      <Err m={save} />
    </div>
  );
}
