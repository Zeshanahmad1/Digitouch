/**
 * Universal Operations Utility Center: one page for the everyday calculators, converters and checks.
 * It reuses the existing tool conventions (route + sidebar entry + header icon) and adds no second navigation system.
 * Which tools appear follows util-catalog.ts, and the tools that call the server are enforced again by the API.
 */
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { Activity, ArrowLeft, ArrowLeftRight, Braces, Clock, Coins, FileText, Network, QrCode, Radio, Search, Shield, Star, Timer, Wrench } from "lucide-react";
import { Note, btn } from "@/components/utility-ui";
import { CATEGORY_LABEL, TOOLS, allowedTools, canUse, pushRecentTool, readList, searchTools, toggleFav, toolHref, writeList, type Category, type Tool } from "@/lib/util-catalog";

const CAT_STYLE: Record<Category, { Icon: React.ComponentType<{ size?: number }>; h: number }> = {
  network: { Icon: Network, h: 205 }, time: { Icon: Clock, h: 262 }, money: { Icon: Coins, h: 42 }, convert: { Icon: ArrowLeftRight, h: 174 },
  telecom: { Icon: Radio, h: 330 }, sla: { Icon: Timer, h: 18 }, security: { Icon: Shield, h: 150 }, data: { Icon: Braces, h: 230 },
  status: { Icon: Activity, h: 120 }, qr: { Icon: QrCode, h: 290 }, docs: { Icon: FileText, h: 0 },
};
const hue = (c: Category) => ({ ["--h" as string]: CAT_STYLE[c].h }) as React.CSSProperties;

const calc = () => import("@/components/utility-calculators");
const live = () => import("@/components/utility-live");
type CalcMod = Awaited<ReturnType<typeof calc>>;
type LiveMod = Awaited<ReturnType<typeof live>>;

const fromCalc = (pick: (m: CalcMod) => React.ComponentType) => lazy(() => calc().then((m) => ({ default: pick(m) })));
const fromLive = <P extends object>(pick: (m: LiveMod) => React.ComponentType<P>) => lazy(() => live().then((m) => ({ default: pick(m) })));

const Subnet = fromCalc((m) => m.SubnetTool), Ipv6 = fromCalc((m) => m.Ipv6Tool), Mac = fromCalc((m) => m.MacTool), Units = fromCalc((m) => m.UnitsTool), Sms = fromCalc((m) => m.SmsTool), Telecom = fromCalc((m) => m.TelecomTool), SlaT = fromCalc((m) => m.SlaTool),
  Password = fromCalc((m) => m.PasswordTool), Hash = fromCalc((m) => m.HashTool), JsonXml = fromCalc((m) => m.JsonXmlTool), Csv = fromCalc((m) => m.CsvTool), Api = fromCalc((m) => m.ApiTool);
const ClockPanel = fromLive((m) => m.ClockTool), Currency = fromLive((m) => m.CurrencyTool), Diagnostics = fromLive((m) => m.DiagnosticsTool), Status = fromLive((m) => m.StatusTool), Qr = fromLive((m) => m.QrTool), Pdf = fromLive((m) => m.PdfTool), Sheet = fromLive((m) => m.SheetTool);

export type UtilityProps = { role: string; isDesk: boolean; userId: string };

function ToolBody({ id, role, go, qrRef }: { id: string; role: string; go: (href: string) => void; qrRef: string }) {
  const staff = ["superadmin", "super_admin", "admin"].includes(role);
  switch (id) {
    case "subnet": return <Subnet />; case "ipv6": return <Ipv6 />; case "mac": return <Mac />; case "units": return <Units />; case "sms": return <Sms />; case "telecom": return <Telecom />; case "sla": return <SlaT />;
    case "password": return <Password />; case "hash": return <Hash />; case "json": return <JsonXml />; case "csv": return <Csv />; case "api": return <Api />;
    case "clock": return <ClockPanel />; case "currency": return <Currency isStaff={staff} />; case "diagnostics": return <Diagnostics />; case "status": return <Status go={go} />; case "qr": return <Qr go={go} initialRef={qrRef} />; case "pdf": return <Pdf />; case "sheet": return <Sheet />;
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

  const Card = ({ t }: { t: Tool }) => {
    const { Icon } = CAT_STYLE[t.category];
    const fav = favs.includes(t.id);
    return (
      <div className="ut-card" style={hue(t.category)}>
        <button type="button" className="ut-open" onClick={() => open(t.id)}>
          <span className="ut-ico" aria-hidden="true"><Icon size={19} /></span>
          <span className="ut-title pr-7">{t.title}</span>
          <span className="ut-blurb">{t.blurb}</span>
          <span className="ut-tag">{CATEGORY_LABEL[t.category]}</span>
        </button>
        <button type="button" aria-label={fav ? `Remove ${t.title} from favorites` : `Add ${t.title} to favorites`} aria-pressed={fav} className="ut-star" onClick={() => star(t.id)}>
          <Star size={15} className={fav ? "fill-amber-400 text-amber-500" : ""} />
        </button>
      </div>
    );
  };

  if (current) {
    return (
      <div className="space-y-4">
        <div className="ut-toolbar" style={hue(current.category)}>
          <button type="button" className={btn} onClick={() => setLocation("/utility-center")}><ArrowLeft size={14} />All tools</button>
          <span className="ut-ico" aria-hidden="true">{(() => { const I = CAT_STYLE[current.category].Icon; return <I size={18} />; })()}</span>
          <div className="min-w-0 flex-1"><h1 className="text-lg font-black leading-tight tracking-tight">{current.title}</h1><p className="text-xs text-muted-foreground">{current.blurb}</p></div>
          {allowed && <button type="button" className={btn} aria-pressed={favs.includes(current.id)} onClick={() => star(current.id)}><Star size={13} className={favs.includes(current.id) ? "fill-amber-400 text-amber-500" : ""} />{favs.includes(current.id) ? "Favorite" : "Add to favorites"}</button>}
        </div>
        {allowed ? <Suspense fallback={<p className="py-10 text-sm text-muted-foreground">Loading…</p>}><ToolBody id={current.id} role={role} go={setLocation} qrRef={qrRef} /></Suspense>
          : <Note tone="amber">This tool is not available for your role. Ask your administrator if you need it.</Note>}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="ut-hero">
        <span className="gop-badge" aria-hidden="true"><Wrench size={20} /></span>
        <div className="min-w-0 flex-1">
          <h1 className="ut-h1 text-[17px] font-black tracking-tight">Utility Center</h1>
          <p>Calculators, converters and checks in one place. Calculators run in your browser; network and status tools run through the server under your role's permissions.</p>
        </div>
        <div className="flex gap-2"><div className="ut-stat"><b>{tools.length}</b><span>Tools</span></div><div className="ut-stat"><b>{cats.length}</b><span>Groups</span></div><div className="ut-stat"><b>{favs.length}</b><span>Favorites</span></div></div>
      </div>
      <div className="ut-search"><Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><input autoFocus aria-label="Search tools" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tools: subnet, sms, currency, password…" /></div>
      {!q && favs.length > 0 && <section aria-label="Favorites"><h2 className="ut-h">Favorites</h2><div className="ut-grid">{byId(favs).map((t) => <Card key={t.id} t={t} />)}</div></section>}
      {!q && recent.length > 0 && <section aria-label="Recently used"><h2 className="ut-h">Recently used</h2><div className="flex flex-wrap gap-2">{byId(recent).slice(0, 6).map((t) => <button key={t.id} type="button" className="ut-pill" onClick={() => open(t.id)}>{t.title}</button>)}</div></section>}
      <div className="ut-pills" role="tablist" aria-label="Categories">
        <button type="button" role="tab" aria-selected={cat === "all"} className="ut-pill" onClick={() => setCat("all")}>All ({tools.length})</button>
        {cats.map((c) => <button key={c} type="button" role="tab" aria-selected={cat === c} className="ut-pill" onClick={() => setCat(c)}>{CATEGORY_LABEL[c]}</button>)}
      </div>
      {shown.length ? <div className="ut-grid">{shown.map((t) => <Card key={t.id} t={t} />)}</div> : <p className="rounded-2xl border border-dashed border-border py-10 text-center text-sm text-muted-foreground">No tool matches “{q}”. Try a shorter word.</p>}
    </div>
  );
}
