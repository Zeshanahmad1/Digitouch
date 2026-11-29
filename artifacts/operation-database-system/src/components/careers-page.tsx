// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Public careers page (no sign-in): open, closed and previous positions from /public/careers/overview, a vacancy page and a step-by-step
 * application form with the full background (education, experience, skills, salary and availability, references).
 * Nothing here is mocked: an empty list says so. Closed and previous positions can be read but not applied for.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useRoute } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Briefcase, CheckCircle2, Clock, Loader2, MapPin, Plus, Search, Send, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { BrandLogo } from "@/components/brand-logo";
import { useCompanyName } from "@/lib/api-client-react";

const TYPE = { full_time: "Full time", part_time: "Part time", contract: "Contract", internship: "Internship", temporary: "Temporary" };
const LEVEL = { matric: "Matric / O-level", intermediate: "Intermediate / A-level", diploma: "Diploma", bachelors: "Bachelor's", masters: "Master's", phd: "PhD", other: "Other" };
const money = (s: any) => (s ? `${s.currency} ${Number(s.min).toLocaleString()} – ${Number(s.max).toLocaleString()}` : "");
const day = (d?: string) => (d ? new Date(d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "");
const GROUPS = [["open", "Open positions"], ["closed", "Closed positions"], ["previous", "Previous positions"]];

function Header({ company, counts }: any) {
  return (
    <header className="cr-hero">
      <div className="cr-wrap">
        <div className="cr-brand"><BrandLogo size={38} radius={10} /><div><strong>{company ?? "Digi-Touch"} Careers</strong><span>Join the team</span></div></div>
        <h1>Build your career with us</h1>
        <p>Browse our open positions, see what we have closed recently and what we hired for before. Every application is read by a person in HR.</p>
        {counts && <div className="cr-meta"><span className="cr-chip is-open">{counts.open} open</span><span className="cr-chip is-closed">{counts.closed} closed recently</span><span className="cr-chip is-previous">{counts.previous} previous</span></div>}
      </div>
    </header>
  );
}

function JobCard({ j }: any) {
  return (
    <Link href={`/careers/${j.slug}`} className="cr-job">
      <div className="cr-meta"><span className={`cr-chip is-${j.group}`}>{j.group === "open" ? "Open" : j.group === "closed" ? "Closed" : "Previous"}</span>{j.positions > 1 && <span className="cr-chip">{j.positions} positions</span>}</div>
      <h3>{j.title}</h3>
      <div className="cr-meta">
        {j.department && <span className="cr-chip"><Briefcase size={12} /> {j.department}</span>}
        {j.location && <span className="cr-chip"><MapPin size={12} /> {j.location}</span>}
        <span className="cr-chip">{TYPE[j.employmentType]}</span>
        {j.salary && <span className="cr-chip">{money(j.salary)}</span>}
      </div>
      <p className="cr-muted">{j.summary}{j.summary?.length >= 220 ? "…" : ""}</p>
      <p className="cr-muted"><Clock size={12} style={{ verticalAlign: "-2px" }} /> {j.group === "open" ? (j.closingDate ? `Apply by ${day(j.closingDate)}` : j.postedAt ? `Posted ${day(j.postedAt)}` : "Accepting applications") : j.closedOn ? `Closed ${day(j.closedOn)}` : "Closed"}</p>
    </Link>
  );
}

function List() {
  const q = useQuery({ queryKey: ["careers-overview"], queryFn: () => apiFetch<any>("/public/careers/overview"), retry: 1 });
  const [tab, setTab] = useState("open");
  const [f, setF] = useState({ q: "", dept: "", type: "", loc: "" });
  const all = q.data?.[tab] ?? [];
  const shown = useMemo(() => all.filter((j: any) => (!f.q || `${j.title} ${j.department} ${j.location} ${j.summary}`.toLowerCase().includes(f.q.toLowerCase())) && (!f.dept || j.department === f.dept) && (!f.type || j.employmentType === f.type) && (!f.loc || j.location === f.loc)), [all, f]);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="cr-page">
      <Header company={q.data?.company} counts={q.data?.counts} />
      <main className="cr-wrap cr-body">
        <div className="cr-tabs" role="tablist" aria-label="Positions">
          {GROUPS.map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-active" : ""} onClick={() => setTab(k)}>{l}<span className="cr-n">{q.data?.counts?.[k] ?? 0}</span></button>)}
        </div>
        <div className="cr-filters">
          <label style={{ position: "relative" }}><Search size={15} style={{ position: "absolute", left: 11, top: 12, opacity: .5 }} /><input style={{ paddingLeft: 32 }} placeholder="Search by title, skill or place" value={f.q} onChange={set("q")} aria-label="Search positions" /></label>
          <select value={f.dept} onChange={set("dept")} aria-label="Department"><option value="">All departments</option>{(q.data?.departments ?? []).map((d: string) => <option key={d}>{d}</option>)}</select>
          <select value={f.type} onChange={set("type")} aria-label="Type"><option value="">All types</option>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select value={f.loc} onChange={set("loc")} aria-label="Location"><option value="">All locations</option>{(q.data?.locations ?? []).map((d: string) => <option key={d}>{d}</option>)}</select>
        </div>
        {tab !== "open" && <p className="cr-muted">{tab === "closed" ? "Positions closed in the last 90 days. They are no longer taking applications." : "Positions we hired for before. Shown for information only."}</p>}
        {q.isLoading && <p style={{ textAlign: "center" }}><Loader2 className="animate-spin" size={20} /></p>}
        {q.isError && <p className="cr-err" role="alert">The positions could not be loaded. Please try again in a moment.</p>}
        {q.data && shown.length === 0 && <div className="cr-empty">{all.length ? "No position matches your search." : tab === "open" ? "There are no open positions right now. Please check back soon." : "Nothing here yet."}</div>}
        <div className="cr-grid">{shown.map((j: any) => <JobCard key={j.slug} j={j} />)}</div>
      </main>
    </div>
  );
}

/* ----------------------------------------------------------------- application form ----------------------------------------------------------------- */
const blankEdu = () => ({ level: "bachelors", degree: "", institute: "", from: "", to: "", grade: "" });
const blankJob = () => ({ employer: "", title: "", from: "", to: "", current: false, duties: "", leaving: "" });
const blankRef = () => ({ name: "", relation: "", company: "", contact: "", mayContact: false });
const START = {
  name: "", email: "", phone: "", city: "", country: "", line: "", nationality: "", coverNote: "",
  fresher: false, education: [blankEdu()], experience: [blankJob()], skills: "", certifications: "", languages: "",
  currentlyEmployed: false, noticeDays: "", currentSalary: "", expectedSalary: "", salaryCurrency: "PKR", availableFrom: "", willingShifts: false, willingRelocate: false, gapNote: "", relativesNote: "", heardFrom: "",
  references: [blankRef()], linkedin: "", github: "", portfolio: "", declaration: false, consent: false, website: "",
};
const STEPS = ["About you", "Education", "Experience", "Skills", "Job details", "References & links", "Review"];

function Apply({ job }: any) {
  const key = `careers-draft:${job.slug}`;
  const [f, setF] = useState(() => { try { return { ...START, ...JSON.parse(sessionStorage.getItem(key) || "{}") }; } catch { return START; } });
  const [step, setStep] = useState(0);
  const [cv, setCv] = useState<any>(null);
  const [fileErr, setFileErr] = useState("");
  const [local, setLocal] = useState("");
  useEffect(() => { try { sessionStorage.setItem(key, JSON.stringify({ ...f, website: "", consent: false, declaration: false })); } catch { /* private mode */ } }, [f, key]);
  const set = (k: string) => (e: any) => setF((x: any) => ({ ...x, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const row = (list: string, i: number, k: string) => (e: any) => setF((x: any) => ({ ...x, [list]: x[list].map((r: any, n: number) => (n === i ? { ...r, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value } : r)) }));
  const add = (list: string, blank: any, max: number) => setF((x: any) => (x[list].length >= max ? x : { ...x, [list]: [...x[list], blank()] }));
  const del = (list: string, i: number) => setF((x: any) => ({ ...x, [list]: x[list].filter((_: any, n: number) => n !== i) }));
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
  const payload = () => ({
    jobSlug: job.slug, formToken: job.formToken, name: f.name, email: f.email, phone: f.phone, coverNote: f.coverNote, consent: f.consent, website: f.website, cv,
    background: {
      address: { line: f.line, city: f.city, country: f.country }, nationality: f.nationality, fresher: f.fresher,
      education: f.education.filter((e: any) => e.degree || e.institute), experience: f.fresher ? [] : f.experience.filter((e: any) => e.employer || e.title),
      skills: f.skills, certifications: f.certifications, languages: f.languages, currentlyEmployed: f.currentlyEmployed, noticeDays: f.noticeDays, currentSalary: f.currentSalary, expectedSalary: f.expectedSalary,
      salaryCurrency: f.salaryCurrency, availableFrom: f.availableFrom, willingShifts: f.willingShifts, willingRelocate: f.willingRelocate, gapNote: f.gapNote, relativesNote: f.relativesNote, heardFrom: f.heardFrom,
      references: f.references.filter((r: any) => r.name), links: { linkedin: f.linkedin, github: f.github, portfolio: f.portfolio }, declaration: f.declaration,
    },
  });
  const send = useMutation({ mutationFn: () => apiFetch<any>("/public/careers/apply", { method: "POST", body: JSON.stringify(payload()) }), onSuccess: () => { try { sessionStorage.removeItem(key); } catch { /* ignore */ } } });
  // light checks per step so people are not sent back from the last page (the server checks everything again)
  const problem = (n: number): string => {
    if (n === 0) return f.name.trim().length < 2 ? "Write your full name." : !/^\S+@\S+\.\S+$/.test(f.email) ? "Write a valid email address." : !f.city.trim() || !f.country.trim() ? "Write your city and country." : "";
    if (n === 1) return f.education.some((e: any) => e.degree.trim().length > 1 && e.institute.trim().length > 1) ? "" : "Add your highest qualification (degree and institute).";
    if (n === 2) return f.fresher || f.experience.some((e: any) => e.employer.trim() && e.title.trim() && e.from && (e.current || e.to)) ? "" : "Add your work experience, or tick the fresh graduate box.";
    return "";
  };
  const go = (n: number) => { if (n > step) { for (let i = step; i < n; i++) { const p = problem(i); if (p) { setLocal(p); setStep(i); return; } } } setLocal(""); setStep(n); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const submit = () => { for (let i = 0; i < 3; i++) { const p = problem(i); if (p) { setLocal(p); setStep(i); return; } } setLocal(""); send.mutate(); };

  if (send.isSuccess) {
    return <div className="cr-ok" role="status"><CheckCircle2 size={28} color="#16a34a" /><strong style={{ fontSize: 18 }}>Thank you. Your application was received.</strong><span>Your reference is <strong>{send.data?.reference}</strong>. Please keep it for any follow-up with HR. If your profile matches, we will contact you by email or phone, and we may send you an online assessment.</span></div>;
  }
  return (
    <form className="cr-panel" onSubmit={(e) => { e.preventDefault(); if (step < STEPS.length - 1) go(step + 1); else submit(); }} noValidate>
      <h2 style={{ margin: 0, fontSize: 18 }}>Apply for this position</h2>
      <div className="cr-steps" role="tablist" aria-label="Application steps">{STEPS.map((s, i) => <button key={s} type="button" role="tab" aria-selected={step === i} className={`${step === i ? "is-active" : ""} ${i < step ? "is-done" : ""}`} onClick={() => go(i)}>{i + 1}. {s}</button>)}</div>

      {step === 0 && <div className="cr-form">
        <div className="cr-g2"><label>Full name *<input value={f.name} onChange={set("name")} maxLength={100} autoComplete="name" /></label><label>Email *<input type="email" value={f.email} onChange={set("email")} maxLength={160} autoComplete="email" /></label></div>
        <div className="cr-g2"><label>Phone / WhatsApp<input value={f.phone} onChange={set("phone")} maxLength={30} autoComplete="tel" /></label><label>Nationality<input value={f.nationality} onChange={set("nationality")} maxLength={60} /></label></div>
        <div className="cr-g2"><label>City *<input value={f.city} onChange={set("city")} maxLength={60} /></label><label>Country *<input value={f.country} onChange={set("country")} maxLength={60} /></label></div>
        <label>Address (optional)<input value={f.line} onChange={set("line")} maxLength={160} /></label>
        <p className="cr-muted">We do not ask for ID numbers, bank details or photos now. If you are hired, HR will ask for them safely during onboarding.</p>
      </div>}

      {step === 1 && <div className="cr-form">
        {f.education.map((e: any, i: number) => (
          <div key={i} className="cr-row">
            <div className="cr-g2"><label>Level<select value={e.level} onChange={row("education", i, "level")}>{Object.entries(LEVEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label><label>Degree / certificate *<input value={e.degree} onChange={row("education", i, "degree")} maxLength={100} placeholder="BS Computer Science" /></label></div>
            <label>Institute *<input value={e.institute} onChange={row("education", i, "institute")} maxLength={120} /></label>
            <div className="cr-g3"><label>From (year)<input value={e.from} onChange={row("education", i, "from")} maxLength={4} inputMode="numeric" placeholder="2018" /></label><label>To (year)<input value={e.to} onChange={row("education", i, "to")} maxLength={7} placeholder="2022 or ongoing" /></label><label>Grade / CGPA<input value={e.grade} onChange={row("education", i, "grade")} maxLength={40} /></label></div>
            {f.education.length > 1 && <button type="button" className="cr-btn" onClick={() => del("education", i)}><Trash2 size={14} /> Remove</button>}
          </div>
        ))}
        {f.education.length < 6 && <button type="button" className="cr-btn" onClick={() => add("education", blankEdu, 6)}><Plus size={14} /> Add another qualification</button>}
      </div>}

      {step === 2 && <div className="cr-form">
        <label className="cr-check"><input type="checkbox" checked={f.fresher} onChange={set("fresher")} /> I am a fresh graduate with no work experience</label>
        {!f.fresher && f.experience.map((e: any, i: number) => (
          <div key={i} className="cr-row">
            <div className="cr-g2"><label>Employer *<input value={e.employer} onChange={row("experience", i, "employer")} maxLength={100} /></label><label>Job title *<input value={e.title} onChange={row("experience", i, "title")} maxLength={100} /></label></div>
            <div className="cr-g2"><label>From *<input type="month" value={e.from} onChange={row("experience", i, "from")} /></label><label>To<input type="month" value={e.to} onChange={row("experience", i, "to")} disabled={e.current} /></label></div>
            <label className="cr-check"><input type="checkbox" checked={e.current} onChange={row("experience", i, "current")} /> I work here now</label>
            <label>What did you do? (key duties and results)<textarea rows={3} value={e.duties} onChange={row("experience", i, "duties")} maxLength={1200} /></label>
            <label>Reason for leaving<input value={e.leaving} onChange={row("experience", i, "leaving")} maxLength={200} /></label>
            {f.experience.length > 1 && <button type="button" className="cr-btn" onClick={() => del("experience", i)}><Trash2 size={14} /> Remove</button>}
          </div>
        ))}
        {!f.fresher && f.experience.length < 8 && <button type="button" className="cr-btn" onClick={() => add("experience", blankJob, 8)}><Plus size={14} /> Add another job</button>}
        {!f.fresher && <label>Any gap in your work history? (optional)<textarea rows={2} value={f.gapNote} onChange={set("gapNote")} maxLength={600} /></label>}
      </div>}

      {step === 3 && <div className="cr-form">
        <label>Skills (comma separated)<input value={f.skills} onChange={set("skills")} maxLength={600} placeholder="BGP, SMPP, Linux, Excel…" /></label>
        <label>Certifications (comma separated)<input value={f.certifications} onChange={set("certifications")} maxLength={600} placeholder="CCNA, ITIL 4…" /></label>
        <label>Languages and level (comma separated)<input value={f.languages} onChange={set("languages")} maxLength={400} placeholder="English – fluent, Urdu – native" /></label>
      </div>}

      {step === 4 && <div className="cr-form">
        <div className="cr-g2"><label>Current salary (optional)<input type="number" min={0} value={f.currentSalary} onChange={set("currentSalary")} /></label><label>Expected salary<input type="number" min={0} value={f.expectedSalary} onChange={set("expectedSalary")} /></label></div>
        <div className="cr-g3"><label>Currency<input value={f.salaryCurrency} onChange={set("salaryCurrency")} maxLength={3} /></label><label>Notice period (days)<input type="number" min={0} max={365} value={f.noticeDays} onChange={set("noticeDays")} /></label><label>Available from<input type="date" value={f.availableFrom} onChange={set("availableFrom")} /></label></div>
        <label className="cr-check"><input type="checkbox" checked={f.currentlyEmployed} onChange={set("currentlyEmployed")} /> I am currently employed</label>
        <label className="cr-check"><input type="checkbox" checked={f.willingShifts} onChange={set("willingShifts")} /> I can work shifts (including nights and weekends)</label>
        <label className="cr-check"><input type="checkbox" checked={f.willingRelocate} onChange={set("willingRelocate")} /> I can relocate if needed</label>
        <div className="cr-g2"><label>How did you hear about us?<input value={f.heardFrom} onChange={set("heardFrom")} maxLength={60} placeholder="LinkedIn, friend, website…" /></label><label>Relatives working with us? (optional)<input value={f.relativesNote} onChange={set("relativesNote")} maxLength={200} /></label></div>
      </div>}

      {step === 5 && <div className="cr-form">
        {f.references.map((r: any, i: number) => (
          <div key={i} className="cr-row">
            <div className="cr-g2"><label>Reference name<input value={r.name} onChange={row("references", i, "name")} maxLength={80} /></label><label>Relationship<input value={r.relation} onChange={row("references", i, "relation")} maxLength={60} placeholder="Former manager" /></label></div>
            <div className="cr-g2"><label>Company<input value={r.company} onChange={row("references", i, "company")} maxLength={100} /></label><label>Phone or email<input value={r.contact} onChange={row("references", i, "contact")} maxLength={120} /></label></div>
            <label className="cr-check"><input type="checkbox" checked={r.mayContact} onChange={row("references", i, "mayContact")} /> This person agrees to be contacted if I am shortlisted</label>
            {f.references.length > 1 && <button type="button" className="cr-btn" onClick={() => del("references", i)}><Trash2 size={14} /> Remove</button>}
          </div>
        ))}
        {f.references.length < 3 && <button type="button" className="cr-btn" onClick={() => add("references", blankRef, 3)}><Plus size={14} /> Add a reference</button>}
        <div className="cr-g3"><label>LinkedIn<input value={f.linkedin} onChange={set("linkedin")} maxLength={300} placeholder="linkedin.com/in/…" /></label><label>GitHub<input value={f.github} onChange={set("github")} maxLength={300} /></label><label>Portfolio / website<input value={f.portfolio} onChange={set("portfolio")} maxLength={300} /></label></div>
        <label>CV (PDF, Word or text, up to 4 MB)<input type="file" accept=".pdf,.doc,.docx,.txt" onChange={pick} /></label>
        {fileErr && <p className="cr-err" role="alert">{fileErr}</p>}
        <label>Message to HR (optional)<textarea rows={3} value={f.coverNote} onChange={set("coverNote")} maxLength={2000} /></label>
      </div>}

      {step === 6 && <div className="cr-form">
        <div className="cr-row">
          <strong>{f.name} · {f.email}</strong>
          <span className="cr-muted">{[f.city, f.country].filter(Boolean).join(", ")} · {f.phone || "no phone"}</span>
          <span className="cr-muted">{f.education.filter((e: any) => e.degree).length} qualification(s) · {f.fresher ? "fresh graduate" : `${f.experience.filter((e: any) => e.employer).length} job(s)`} · {f.references.filter((r: any) => r.name).length} reference(s) · CV {cv ? cv.fileName : "not attached"}</span>
          <span className="cr-muted">Use the step buttons above to change anything.</span>
        </div>
        <input className="cr-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={f.website} onChange={set("website")} />
        <label className="cr-check"><input type="checkbox" checked={f.declaration} onChange={set("declaration")} /> I confirm that the information I gave is true and complete. I understand that false information can end my application or my employment.</label>
        <label className="cr-check"><input type="checkbox" checked={f.consent} onChange={set("consent")} /> I agree that {job.company ?? "the company"} may keep my details and CV to consider me for this and future positions. Only the HR team and the hiring managers involved can see them.</label>
      </div>}

      {(local || send.isError) && <p className="cr-err" role="alert">{local || (send.error as Error).message}</p>}
      <div style={{ display: "flex", gap: 8, justifyContent: "space-between", flexWrap: "wrap" }}>
        <button type="button" className="cr-btn" disabled={step === 0} onClick={() => go(step - 1)}>Back</button>
        {step < STEPS.length - 1
          ? <button type="button" className="cr-btn is-primary" onClick={() => go(step + 1)}>Next</button>
          : <button type="submit" className="cr-btn is-primary" disabled={send.isPending || !f.consent || !f.declaration || !ready}>{send.isPending ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />} Submit application</button>}
      </div>
    </form>
  );
}

function Detail({ slug }: any) {
  const one = useQuery({ queryKey: ["careers-job", slug], queryFn: () => apiFetch<any>(`/public/careers/jobs/${slug}`), retry: 0 });
  const j = one.data;
  const companyName = useCompanyName();
  return (
    <div className="cr-page">
      <Header company={companyName} />
      <main className="cr-wrap cr-body">
        <Link href="/careers" className="cr-muted"><ArrowLeft size={13} style={{ verticalAlign: "-2px" }} /> All positions</Link>
        {one.isLoading && <p style={{ textAlign: "center" }}><Loader2 className="animate-spin" size={20} /></p>}
        {one.isError && <div className="cr-empty" role="alert">This position was not found.</div>}
        {j && (
          <div className="cr-detail">
            <article className="cr-panel">
              <div className="cr-meta"><span className={`cr-chip is-${j.group}`}>{j.group === "open" ? "Open" : j.group === "closed" ? "Closed" : "Previous"}</span></div>
              <h1 style={{ margin: 0, fontSize: 26 }}>{j.title}</h1>
              <div className="cr-meta">{[j.department, TYPE[j.employmentType], j.location].filter(Boolean).map((x: string) => <span key={x} className="cr-chip">{x}</span>)}{j.salary && <span className="cr-chip">{money(j.salary)}</span>}{j.closingDate && <span className="cr-chip">Apply by {day(j.closingDate)}</span>}{j.closedOn && <span className="cr-chip">Closed {day(j.closedOn)}</span>}</div>
              <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{j.description}</div>
              {j.requirements && <><strong>Requirements</strong><div style={{ whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{j.requirements}</div></>}
            </article>
            {j.applyOpen ? <Apply job={{ ...j, company: companyName }} /> : <aside className="cr-panel"><strong>This position is no longer taking applications.</strong><p className="cr-muted">You can see our open positions instead.</p><Link href="/careers" className="cr-btn is-primary">See open positions</Link></aside>}
          </div>
        )}
      </main>
    </div>
  );
}

export default function CareersPage() {
  const [, params] = useRoute("/careers/:slug");
  return params?.slug ? <Detail slug={params.slug} /> : <List />;
}
