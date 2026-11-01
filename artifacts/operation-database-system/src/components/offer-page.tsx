// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * The candidate's secure page for an offer letter, contract or agreement (no sign-in; the personal link is the key).
 * "Accept" records the candidate's typed name, the time and the document version. It is NOT a legal e-signature and the page says so.
 */
import { useState } from "react";
import { useRoute } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { apiFetch, apiUrl } from "@/lib/api-fetch";
import { BrandLogo } from "@/components/brand-logo";
import { PortalShell } from "@/components/portal";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString([], { dateStyle: "long", timeStyle: "short" }) : "");

export default function OfferPage() {
  const [, params] = useRoute("/offer/:token");
  const token = params?.token ?? "";
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["offer", token], queryFn: () => apiFetch<any>(`/public/offer/${token}`), retry: 0, enabled: !!token });
  const [action, setAction] = useState("accept");
  const [typedName, setTypedName] = useState("");
  const [reason, setReason] = useState("");
  const [consent, setConsent] = useState(false);
  const send = useMutation({ mutationFn: () => apiFetch<any>(`/public/offer/${token}/respond`, { method: "POST", body: JSON.stringify({ action, typedName, reason, consent }) }), onSuccess: () => qc.invalidateQueries({ queryKey: ["offer", token] }) });
  const d = q.data;
  return (
    <PortalShell embed>
      <header className="pt-brand"><BrandLogo size={36} radius={10} /><div><strong>{d?.company ?? "Digi-Touch"}</strong><span>Secure document</span></div></header>
      {q.isLoading && <p className="pt-center"><Loader2 className="animate-spin" size={18} /></p>}
      {q.isError && <p className="pt-error" role="alert">This link is not valid any more. Please contact the HR team that sent it to you.</p>}
      {d && (
        <>
          <h1 className="pt-title">{d.kindLabel}{d.job ? `: ${d.job}` : ""}</h1>
          <p className="pt-muted" style={{ fontSize: 13 }}>Prepared for {d.candidateName} · version {d.version}{d.expiresAt && d.canRespond ? ` · please answer by ${when(d.expiresAt)}` : ""}</p>
          <div style={{ whiteSpace: "pre-wrap", border: "2px solid #e5e7eb", borderRadius: 10, padding: 14, margin: "10px 0", background: "#fff", color: "#111827", lineHeight: 1.55 }}>{d.body.replace(/^# /gm, "")}</div>
          {d.status !== "expired" && <p><a className="pt-btn" href={apiUrl(`/public/offer/${token}/pdf`)} rel="noopener noreferrer"><Download size={14} /> Download PDF</a></p>}
          {d.status === "expired" && <p className="pt-error" role="alert">This link has expired. Please contact HR for a new one.</p>}
          {d.response && (
            <p className="pt-success" role="status">You {d.response.action === "accept" ? "accepted" : "declined"} this document on {when(d.respondedAt)}{d.response.typedName ? ` as ${d.response.typedName}` : ""}. HR has been told. Thank you.</p>
          )}
          {d.canRespond && !send.isSuccess && (
            <form className="pt-form" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
              <h2 className="pt-title" style={{ fontSize: 17 }}>Your answer</h2>
              <label style={{ display: "flex", gap: 8 }}><input type="radio" name="a" checked={action === "accept"} onChange={() => setAction("accept")} style={{ width: "auto" }} /> I accept</label>
              <label style={{ display: "flex", gap: 8 }}><input type="radio" name="a" checked={action === "decline"} onChange={() => setAction("decline")} style={{ width: "auto" }} /> I decline</label>
              {action === "accept"
                ? <label>Type your full name<input required minLength={3} maxLength={100} value={typedName} onChange={(e) => setTypedName(e.target.value)} autoComplete="name" /></label>
                : <label>Reason (optional)<textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} style={{ width: "auto", marginTop: 3 }} />
                <span>I have read this document and this answer is mine. {action === "accept" ? "Typing my name records my acceptance with the date and time. This page is not a legal electronic signature." : ""}</span></label>
              {send.isError && <p className="pt-error" role="alert">{(send.error as Error).message}</p>}
              <button type="submit" className="pt-btn pt-btn-primary" disabled={send.isPending || !consent}>{send.isPending ? <Loader2 size={15} className="animate-spin" /> : null} Send my answer</button>
            </form>
          )}
        </>
      )}
    </PortalShell>
  );
}
