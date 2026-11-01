// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Public careers page (no sign-in): open vacancies from /public/careers/jobs and an online application form.
 * Nothing here is mocked: an empty list says so. No confirmation email is promised (the reference number is shown instead).
 */
import { useEffect, useState } from "react";
import { Link, useRoute } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, MapPin, Send } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { BrandLogo } from "@/components/brand-logo";
import { PortalShell } from "@/components/portal";

const TYPE = { full_time: "Full time", part_time: "Part time", contract: "Contract", internship: "Internship", temporary: "Temporary" };
const money = (s: any) => (s ? `${s.currency} ${Number(s.min).toLocaleString()} – ${Number(s.max).toLocaleString()}` : "");

function Header() {
  return (
    <header className="pt-brand">
      <BrandLogo size={36} radius={10} />
      <div><strong>Digi-Touch Careers</strong><span>Open positions</span></div>
    </header>
  );
}

function Apply({ job }: any) {
  const [f, setF] = useState({ name: "", email: "", phone: "", location: "", linkedin: "", coverNote: "", consent: false, website: "" });
  const [cv, setCv] = useState<any>(null);
  const [fileErr, setFileErr] = useState("");
  const set = (k: string) => (e: any) => setF((x) => ({ ...x, [k]: e.target.value }));
  const pick = (e: any) => {
    setFileErr(""); setCv(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) { setFileErr("The file is larger than 4 MB."); return; }
    const r = new FileReader();
    r.onload = () => setCv({ fileName: file.name, dataBase64: String(r.result).split(",")[1] ?? "" });
    r.onerror = () => setFileErr("The file could not be read.");
    r.readAsDataURL(file);
  };
  // The page gets a signed, time-stamped token with the vacancy; the server refuses forms sent faster than a person can fill them in.
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = window.setTimeout(() => setReady(true), 5000); return () => window.clearTimeout(t); }, []);
  const send = useMutation({ mutationFn: () => apiFetch<any>("/public/careers/apply", { method: "POST", body: JSON.stringify({ ...f, jobSlug: job.slug, formToken: job.formToken, cv }) }) });
  if (send.isSuccess) {
    return <p className="pt-success" role="status">Thank you. Your application was received. Your reference is <strong>{send.data?.reference}</strong>. Please keep it for any follow-up with HR.</p>;
  }
  return (
    <form className="pt-form" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
      <h2 className="pt-title" style={{ fontSize: 17 }}>Apply for this position</h2>
      <div className="pt-grid2">
        <label>Full name *<input required minLength={2} maxLength={100} value={f.name} onChange={set("name")} autoComplete="name" /></label>
        <label>Email *<input required type="email" maxLength={160} value={f.email} onChange={set("email")} autoComplete="email" /></label>
      </div>
      <div className="pt-grid2">
        <label>Phone<input maxLength={30} value={f.phone} onChange={set("phone")} autoComplete="tel" /></label>
        <label>City / country<input maxLength={80} value={f.location} onChange={set("location")} /></label>
      </div>
      <label>LinkedIn profile (optional)<input maxLength={300} value={f.linkedin} onChange={set("linkedin")} placeholder="linkedin.com/in/your-name" /></label>
      <label>CV (PDF, Word or text, up to 4 MB)<input type="file" accept=".pdf,.doc,.docx,.txt" onChange={pick} /></label>
      {fileErr && <p className="pt-error" role="alert">{fileErr}</p>}
      <label>Message to HR (optional)<textarea rows={4} maxLength={2000} value={f.coverNote} onChange={set("coverNote")} /></label>
      <input className="pt-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={f.website} onChange={set("website")} />
      <label style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <input type="checkbox" checked={f.consent} onChange={(e) => setF((x) => ({ ...x, consent: e.target.checked }))} style={{ width: "auto", marginTop: 3 }} />
        <span>I agree that Digi-Touch may keep my details and CV to consider me for this and future positions. Only the HR team can see them.</span>
      </label>
      {send.isError && <p className="pt-error" role="alert">{(send.error as Error).message}</p>}
      <button type="submit" className="pt-btn pt-btn-primary" disabled={send.isPending || !f.consent || !ready}>{send.isPending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Submit application</button>
    </form>
  );
}

export default function CareersPage() {
  const [, params] = useRoute("/careers/:slug");
  const slug = params?.slug;
  const list = useQuery({ queryKey: ["careers-jobs"], queryFn: () => apiFetch<any[]>("/public/careers/jobs"), enabled: !slug, retry: 1 });
  const one = useQuery({ queryKey: ["careers-job", slug], queryFn: () => apiFetch<any>(`/public/careers/jobs/${slug}`), enabled: !!slug, retry: 0 });
  return (
    <PortalShell embed>
      <Header />
      {!slug && (
        <>
          <h1 className="pt-title">Join our team</h1>
          {list.isLoading && <p className="pt-center"><Loader2 className="animate-spin" size={18} /></p>}
          {list.isError && <p className="pt-error" role="alert">The vacancies could not be loaded. Please try again in a moment.</p>}
          {list.data && list.data.length === 0 && <p className="pt-muted">There are no open positions right now. Please check back soon.</p>}
          {(list.data ?? []).map((j: any) => (
            <Link key={j.slug} href={`/careers/${j.slug}`} className="pt-mine" style={{ display: "block", textDecoration: "none", color: "inherit", marginBottom: 10 }}>
              <strong>{j.title}</strong>
              <div className="pt-muted" style={{ fontSize: 13 }}>
                {[j.department, TYPE[j.employmentType], j.location].filter(Boolean).join(" · ")}{j.salary ? ` · ${money(j.salary)}` : ""}
              </div>
              <div style={{ fontSize: 13, marginTop: 4 }}>{j.summary}{j.summary?.length >= 220 ? "…" : ""}</div>
            </Link>
          ))}
        </>
      )}
      {slug && (
        <>
          <Link href="/careers" className="pt-muted" style={{ fontSize: 13 }}><ArrowLeft size={13} style={{ verticalAlign: "-2px" }} /> All positions</Link>
          {one.isLoading && <p className="pt-center"><Loader2 className="animate-spin" size={18} /></p>}
          {one.isError && <p className="pt-error" role="alert">This vacancy is no longer open.</p>}
          {one.data && (
            <>
              <h1 className="pt-title">{one.data.title}</h1>
              <p className="pt-muted"><MapPin size={13} style={{ verticalAlign: "-2px" }} /> {[one.data.department, TYPE[one.data.employmentType], one.data.location].filter(Boolean).join(" · ")}
                {one.data.salary ? ` · ${money(one.data.salary)}` : ""}{one.data.closingDate ? ` · Apply by ${one.data.closingDate}` : ""}</p>
              <div style={{ whiteSpace: "pre-wrap", margin: "10px 0" }}>{one.data.description}</div>
              {one.data.requirements && <><strong>Requirements</strong><div style={{ whiteSpace: "pre-wrap", margin: "6px 0 14px" }}>{one.data.requirements}</div></>}
              <Apply job={one.data} />
            </>
          )}
        </>
      )}
    </PortalShell>
  );
}
