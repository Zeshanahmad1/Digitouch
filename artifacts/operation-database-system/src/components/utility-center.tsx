/**
 * Universal Operations Utility Center: one page for the everyday calculators, converters and checks.
 * It reuses the existing tool conventions (route + sidebar entry + header icon) and adds no second navigation system.
 * Which tools appear follows util-catalog.ts, and the tools that call the server are enforced again by the API.
 */
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ArrowLeft, Search, Star, Wrench } from "lucide-react";
import { Note, btn, field } from "@/components/utility-ui";
import { CATEGORY_LABEL, TOOLS, allowedTools, canUse, pushRecentTool, readList, searchTools, toggleFav, toolHref, writeList, type Category, type Tool } from "@/lib/util-catalog";

const calc = () => import("@/components/utility-calculators");
const live = () => import("@/components/utility-live");
type CalcMod = Awaited<ReturnType<typeof calc>>;
type LiveMod = Awaited<ReturnType<typeof live>>;

const fromCalc = (pick: (m: CalcMod) => React.ComponentType) => lazy(() => calc().then((m) => ({ default: pick(m) })));
const fromLive = <P extends object>(pick: (m: LiveMod) => React.ComponentType<P>) => lazy(() => live().then((m) => ({ default: pick(m) })));

const Subnet = fromCalc((m) => m.SubnetTool), Ipv6 = fromCalc((m) => m.Ipv6Tool), Mac = fromCalc((m) => m.MacTool), Units = fromCalc((m) => m.UnitsTool), Sms = fromCalc((m) => m.SmsTool), Telecom = fromCalc((m) => m.TelecomTool), SlaT = fromCalc((m) => m.SlaTool),
  Password = fromCalc((m) => m.PasswordTool), Hash = fromCalc((m) => m.HashTool), JsonXml = fromCalc((m) => m.JsonXmlTool), Csv = fromCalc((m) => m.CsvTool), Api = fromCalc((m) => m.ApiTool);
const Clock = fromLive((m) => m.ClockTool), Currency = fromLive((m) => m.CurrencyTool), Diagnostics = fromLive((m) => m.DiagnosticsTool), Status = fromLive((m) => m.StatusTool), Qr = fromLive((m) => m.QrTool), Pdf = fromLive((m) => m.PdfTool), Sheet = fromLive((m) => m.SheetTool);

export type UtilityProps = { role: string; isDesk: boolean; userId: string };

function ToolBody({ id, role, go, qrRef }: { id: string; role: string; go: (href: string) => void; qrRef: string }) {
  const staff = ["superadmin", "super_admin", "admin"].includes(role);
  switch (id) {
    case "subnet": return <Subnet />; case "ipv6": return <Ipv6 />; case "mac": return <Mac />; case "units": return <Units />; case "sms": return <Sms />; case "telecom": return <Telecom />; case "sla": return <SlaT />;
    case "password": return <Password />; case "hash": return <Hash />; case "json": return <JsonXml />; case "csv": return <Csv />; case "api": return <Api />;
    case "clock": return <Clock />; case "currency": return <Currency isStaff={staff} />; case "diagnostics": return <Diagnostics />; case "status": return <Status go={go} />; case "qr": return <Qr go={go} initialRef={qrRef} />; case "pdf": return <Pdf />; case "sheet": return <Sheet />;
    default: return null;
  }
}

export default function UtilityCenterPage({ role, isDesk, userId }: UtilityProps) {
  const search = useSearch();
  const [, setLocation] = useLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const toolId = params.get("tool") ?? "";
  const qrRef = params.get("ref") ?? "";
  const ctx = useMemo(() => ({ role, isDesk }), [role, isDesk]);
  const tools = useMemo(() => allowedTools(ctx), [ctx]);
  const [q, setQ] = useState(""); const [cat, setCat] = useState<Category | "all">("all");
  const [favs, setFavs] = useState<string[]>(() => readList("fav", userId)); const [recent, setRecent] = useState<string[]>(() => readList("recent", userId));
  const current = TOOLS.find((t) => t.id === toolId);
  const allowed = current ? canUse(current.access, ctx) : false;

  useEffect(() => { if (current && allowed) setRecent((r) => { const n = pushRecentTool(r, current.id); writeList("recent", userId, n); return n; }); }, [current, allowed, userId]);
  const open = (id: string) => setLocation(toolHref(id));
  const star = (id: string) => setFavs((f) => { const n = toggleFav(f, id); writeList("fav", userId, n); return n; });

  const shown = useMemo(() => searchTools(tools, q).filter((t) => cat === "all" || t.category === cat), [tools, q, cat]);
  const cats = useMemo(() => [...new Set(tools.map((t) => t.category))], [tools]);
  const byId = (ids: string[]) => ids.map((id) => tools.find((t) => t.id === id)).filter((t): t is Tool => Boolean(t));

  const Card = ({ t }: { t: Tool }) => (
    <div className="relative rounded-xl border border-border bg-card p-3 text-left shadow-sm hover:border-primary/60">
      <button type="button" className="block w-full text-left" onClick={() => open(t.id)}>
        <p className="pr-7 text-sm font-extrabold">{t.title}</p><p className="mt-0.5 text-xs text-muted-foreground">{t.blurb}</p>
        <p className="mt-2 text-[10px] font-black uppercase tracking-[.12em] text-primary">{CATEGORY_LABEL[t.category]}</p>
      </button>
      <button type="button" aria-label={favs.includes(t.id) ? `Remove ${t.title} from favorites` : `Add ${t.title} to favorites`} aria-pressed={favs.includes(t.id)} className="absolute right-2 top-2 rounded p-1 hover:bg-muted" onClick={() => star(t.id)}><Star size={15} className={favs.includes(t.id) ? "fill-amber-400 text-amber-500" : "text-muted-foreground"} /></button>
    </div>
  );

  if (current) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={btn} onClick={() => setLocation("/utility-center")}><ArrowLeft size={14} />All tools</button>
          <h1 className="text-xl font-black tracking-tight">{current.title}</h1>
          {allowed && <button type="button" className={btn} aria-pressed={favs.includes(current.id)} onClick={() => star(current.id)}><Star size={13} className={favs.includes(current.id) ? "fill-amber-400 text-amber-500" : ""} />{favs.includes(current.id) ? "Favorite" : "Add to favorites"}</button>}
        </div>
        {allowed ? <Suspense fallback={<p className="py-10 text-sm text-muted-foreground">Loading…</p>}><ToolBody id={current.id} role={role} go={setLocation} qrRef={qrRef} /></Suspense>
          : <Note tone="amber">This tool is not available for your role. Ask your administrator if you need it.</Note>}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex items-start gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Wrench size={20} aria-hidden="true" /></span>
        <div><h1 className="text-xl font-black tracking-tight">Utility Center</h1><p className="mt-0.5 max-w-2xl text-sm text-muted-foreground">Everyday calculators, converters and checks in one place. Calculators run in your browser; network and status tools run through the server under your role's permissions.</p></div></header>
      <div className="relative"><Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><input autoFocus aria-label="Search tools" className={`${field} mt-0 pl-9`} placeholder="Search tools (subnet, sms, pkr, dns, pdf…)" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {!q && favs.length > 0 && <section aria-label="Favorites"><h2 className="mb-2 text-xs font-black uppercase tracking-[.14em] text-muted-foreground">Favorites</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{byId(favs).map((t) => <Card key={t.id} t={t} />)}</div></section>}
      {!q && recent.length > 0 && <section aria-label="Recently used"><h2 className="mb-2 text-xs font-black uppercase tracking-[.14em] text-muted-foreground">Recently used</h2><div className="flex flex-wrap gap-2">{byId(recent).map((t) => <button key={t.id} type="button" className={btn} onClick={() => open(t.id)}>{t.title}</button>)}</div></section>}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Categories"><button type="button" role="tab" aria-selected={cat === "all"} className={cat === "all" ? "rounded-lg bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground" : btn} onClick={() => setCat("all")}>All ({tools.length})</button>
        {cats.map((c) => <button key={c} type="button" role="tab" aria-selected={cat === c} className={cat === c ? "rounded-lg bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground" : btn} onClick={() => setCat(c)}>{CATEGORY_LABEL[c]}</button>)}</div>
      {shown.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{shown.map((t) => <Card key={t.id} t={t} />)}</div> : <p className="rounded-xl border border-dashed border-border py-8 text-center text-sm text-muted-foreground">No tool matches “{q}”.</p>}
    </div>
  );
}
