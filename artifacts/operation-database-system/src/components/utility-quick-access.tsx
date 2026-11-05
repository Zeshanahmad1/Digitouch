/**
 * Compact "Tools" icon for the existing header. Opens a small panel: search, favorites, recently used, categories and quick launch.
 * It only lists tools the person's role may use and opens them on the Utility Center page (no second navigation system).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Star, Wrench } from "lucide-react";
import { CATEGORY_LABEL, allowedTools, readList, searchTools, toolHref, type Category, type Tool } from "@/lib/util-catalog";

export default function UtilityQuickAccess({ role, isDesk, userId, go }: { role: string; isDesk: boolean; userId: string; go: (href: string) => void }) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const tools = useMemo(() => allowedTools({ role, isDesk }), [role, isDesk]);
  const favs = useMemo(() => (open ? readList("fav", userId) : []), [open, userId]);
  const recent = useMemo(() => (open ? readList("recent", userId) : []), [open, userId]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey); window.addEventListener("mousedown", onDown);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("mousedown", onDown); };
  }, [open]);
  if (!role || !tools.length) return null;
  const launch = (href: string) => { setOpen(false); setQ(""); go(href); };
  const byId = (ids: string[]) => ids.map((id) => tools.find((t) => t.id === id)).filter((t): t is Tool => Boolean(t));
  const Item = ({ t }: { t: Tool }) => <button type="button" role="menuitem" className="flex w-full flex-col rounded-md px-2.5 py-1.5 text-left hover:bg-muted" onClick={() => launch(toolHref(t.id))}><span className="text-xs font-bold">{t.title}</span><span className="truncate text-[11px] text-muted-foreground">{t.blurb}</span></button>;
  const hits = q.trim() ? searchTools(tools, q).slice(0, 8) : [];
  const cats = [...new Set(tools.map((t) => t.category))] as Category[];
  const quick = ["clock", "currency", "subnet", "units", "sms"].map((id) => tools.find((t) => t.id === id)).filter((t): t is Tool => Boolean(t));
  return (
    <div className="relative" ref={box}>
      <button type="button" className="sb-icon" aria-label="Tools" aria-haspopup="menu" aria-expanded={open} title="Tools" onClick={() => setOpen((o) => !o)}><Wrench size={16} /></button>
      {open && (
        <div role="menu" aria-label="Tools" className="absolute right-0 top-full z-50 mt-2 max-h-[75vh] w-[min(22rem,calc(100vw-1.5rem))] overflow-auto rounded-xl border border-border bg-card p-2 shadow-xl">
          <div className="relative mb-2"><Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><input autoFocus aria-label="Search tools" className="w-full rounded-lg border border-input bg-background py-1.5 pl-8 pr-2 text-xs outline-none focus:border-primary" placeholder="Search tools…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) launch(toolHref(hits[0].id)); }} /></div>
          {q.trim() ? (hits.length ? hits.map((t) => <Item key={t.id} t={t} />) : <p className="p-2 text-xs text-muted-foreground">No tool matches.</p>) : (<>
            {favs.length > 0 && <><p className="flex items-center gap-1 px-2 pt-1 text-[10px] font-black uppercase tracking-[.12em] text-muted-foreground"><Star size={10} />Favorites</p>{byId(favs).map((t) => <Item key={t.id} t={t} />)}</>}
            {recent.length > 0 && <><p className="px-2 pt-2 text-[10px] font-black uppercase tracking-[.12em] text-muted-foreground">Recently used</p>{byId(recent).slice(0, 4).map((t) => <Item key={t.id} t={t} />)}</>}
            <p className="px-2 pt-2 text-[10px] font-black uppercase tracking-[.12em] text-muted-foreground">Quick launch</p>{quick.map((t) => <Item key={t.id} t={t} />)}
            <p className="px-2 pt-2 text-[10px] font-black uppercase tracking-[.12em] text-muted-foreground">Categories</p>
            <div className="flex flex-wrap gap-1.5 px-2 pb-1">{cats.map((c) => <button key={c} type="button" role="menuitem" className="rounded-md border border-border px-2 py-1 text-[11px] font-bold hover:bg-muted" onClick={() => launch(toolHref(tools.find((t) => t.category === c)!.id))}>{CATEGORY_LABEL[c]}</button>)}</div>
          </>)}
          <button type="button" role="menuitem" className="mt-1 w-full rounded-md border border-border px-2.5 py-1.5 text-xs font-extrabold hover:bg-muted" onClick={() => launch("/utility-center")}>Open Utility Center</button>
        </div>
      )}
    </div>
  );
}
