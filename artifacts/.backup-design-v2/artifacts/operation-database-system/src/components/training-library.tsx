// @ts-nocheck -- loosely typed API payloads (see note at the top of src/App.tsx)
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileAudio, FileText, FileVideo, GraduationCap, Image as ImageIcon, Loader2, Newspaper, Pencil, PenLine, Search, Trash2, Upload, Video, X } from "lucide-react";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import pdfWorkerUrl from "pdfjs-dist/legacy/build/pdf.worker.mjs?url";
import { apiFetch, apiUrl, deviceId } from "@/lib/api-fetch";

// PDFs are drawn by the app itself (pdf.js "legacy" build: Chrome, Edge, Firefox, Safari and iPhone/iPad), not by the browser's own PDF viewer,
// so a browser can never block them and there is no download or print button.
pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const ICON = { video: FileVideo, audio: FileAudio, pdf: FileText, image: ImageIcon, text: FileText };
const KIND_LABEL = { video: "Video", audio: "Audio", pdf: "PDF", image: "Picture", text: "Notes" };
/** Two separate sections, so videos and reading material never get mixed up. Each has its own upload box. */
const SECTIONS = {
  videos: {
    label: "Videos", icon: Video, kinds: ["video", "audio"], accept: ".mp4,.m4v,.webm,.mov,.ogv,.mp3,.m4a,.wav,.ogg",
    cats: ["Onboarding", "Tools", "Troubleshooting", "Procedures"],
    intro: "Training videos and audio. Use mp4 (H.264) so they play on every browser and on iPhone, iPad and Mac.",
    empty: "No training video has been added yet.",
  },
  docs: {
    label: "PDFs, Notes & News", icon: Newspaper, kinds: ["pdf", "text", "image"], accept: ".pdf,.txt,.png,.jpg,.jpeg,.gif,.webp",
    cats: ["Article", "News", "Notes", "Guide", "Policy"],
    intro: "PDF files, written notes, articles, news and pictures. Save PowerPoint or Word files as PDF first.",
    empty: "No document, note or article has been added yet.",
  },
};
const sectionOf = (kind: string) => (SECTIONS.videos.kinds.includes(kind) ? "videos" : "docs");
const extOf = (name: string) => (/\.([A-Za-z0-9]{1,5})$/.exec(name || "")?.[1] ?? "").toLowerCase();
const size = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (iso: string) => (iso ? new Date(iso).toLocaleDateString() : "");
const viewUrl = (id: number) => apiUrl(`/training/files/${id}/view`);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sends the file in 512 KB parts, in order. A failed part is retried; a stopped upload removes its unfinished record. */
async function uploadFile(file: File, meta: any, chunkSize: number, onProgress: (p: number) => void, signal: { stop: boolean }) {
  const start = await apiFetch<any>("/training/files", { method: "POST", body: JSON.stringify({ ...meta, fileName: file.name, size: file.size }) });
  const id = start.id;
  try {
    let i = 0;
    while (i < start.chunks) {
      if (signal.stop) throw new Error("Upload stopped.");
      const part = file.slice(i * chunkSize, Math.min(file.size, (i + 1) * chunkSize));
      let sent = false;
      for (let attempt = 0; attempt < 4 && !sent; attempt++) {
        try {
          await apiFetch(`/training/files/${id}/chunks/${i}`, { method: "PUT", body: part, headers: { "Content-Type": "application/octet-stream" } });
          sent = true;
        } catch (e: any) {
          if (attempt === 3 || (e?.status >= 400 && e?.status < 500)) throw e;
          await wait(800 * (attempt + 1));
        }
      }
      i++;
      onProgress(Math.min(99, Math.round((i / start.chunks) * 100)));
    }
    await apiFetch(`/training/files/${id}/complete`, { method: "POST", body: "{}" });
    onProgress(100);
  } catch (e) {
    await apiFetch(`/training/files/${id}`, { method: "DELETE" }).catch(() => undefined);
    throw e;
  }
}

function UploadBox({ data, onDone, section }: any) {
  const sec = SECTIONS[section];
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [progress, setProgress] = useState(-1);
  const [error, setError] = useState("");
  const stop = useRef({ stop: false });
  const input = useRef<HTMLInputElement>(null);
  const busy = progress >= 0;
  const cats = useMemo(() => [...new Set([...sec.cats, ...data.items.filter((x: any) => sectionOf(x.kind) === section).map((x: any) => x.category)])], [data.items, section]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) { setError("Choose a file first."); return; }
    if (!sec.accept.split(",").includes(`.${extOf(file.name)}`)) { setError(`This section accepts: ${sec.accept.replace(/\./g, "")}. Use the other section for this file type.`); return; }
    setError(""); setProgress(0); stop.current = { stop: false };
    try {
      await uploadFile(file, { title, category, description }, data.chunkSize, setProgress, stop.current);
      setFile(null); setTitle(""); setDescription(""); if (input.current) input.current.value = "";
      onDone();
    } catch (err: any) {
      setError(err?.message || "The upload failed. Please try again.");
    } finally {
      setProgress(-1);
    }
  };

  return (
    <form className="tk-card tk-detail" onSubmit={submit} style={{ display: "grid", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}><Upload size={15} style={{ verticalAlign: -2 }} /> {section === "videos" ? "Add a training video" : "Add a PDF, picture or text file"}</h2>
      <p className="tk-muted" style={{ margin: 0, fontSize: 12 }}>{sec.intro} Up to {data.maxMb} MB each. Everyone can open them here, nobody can download them.</p>
      <input ref={input} type="file" accept={sec.accept} disabled={busy} onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, "")); }} />
      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <input className="tk-input" placeholder="Title" maxLength={140} value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} aria-label="Title" />
        <input className="tk-input" placeholder={`Category (for example ${sec.cats[0]})`} maxLength={40} list={`training-cats-${section}`} value={category} disabled={busy} onChange={(e) => setCategory(e.target.value)} aria-label="Category" />
        <datalist id={`training-cats-${section}`}>{cats.map((c: any) => <option key={c} value={c} />)}</datalist>
      </div>
      <textarea className="tk-input" rows={2} maxLength={600} placeholder="Short description (optional)" value={description} disabled={busy} onChange={(e) => setDescription(e.target.value)} aria-label="Description" />
      {busy && (
        <div aria-live="polite">
          <div style={{ height: 8, borderRadius: 99, background: "hsl(var(--muted))", overflow: "hidden" }}><div style={{ width: `${progress}%`, height: "100%", background: "hsl(var(--primary))", transition: "width .2s" }} /></div>
          <p className="tk-muted" style={{ margin: "4px 0 0", fontSize: 12 }}>Uploading {progress}%. Please keep this page open.</p>
        </div>
      )}
      {error && <p className="tk-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <div style={{ display: "flex", gap: 8 }}>
        <button className="tk-btn tk-btn-primary" type="submit" disabled={busy || !file}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Upload</button>
        {busy && <button className="tk-btn" type="button" onClick={() => { stop.current.stop = true; }}>Stop</button>}
      </div>
    </form>
  );
}

/** Write a note, article or news item right here. It is saved as a text file in the same library. */
function NoteBox({ data, onDone }: any) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Notes");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cats = useMemo(() => [...new Set([...SECTIONS.docs.cats, ...data.items.filter((x: any) => sectionOf(x.kind) === "docs").map((x: any) => x.category)])], [data.items]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) { setError("Write a title and some text first."); return; }
    setBusy(true); setError("");
    try {
      const name = `${title.trim().replace(/[^A-Za-z0-9 _-]+/g, "").trim().slice(0, 60) || "note"}.txt`;
      const file = new File([body], name, { type: "text/plain" });
      if (file.size > data.maxMb * 1048576) throw new Error("The text is too long.");
      await uploadFile(file, { title: title.trim(), category, description: "" }, data.chunkSize, () => undefined, { stop: false });
      setTitle(""); setBody(""); onDone();
    } catch (err: any) {
      setError(err?.message || "The note could not be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="tk-card tk-detail" onSubmit={submit} style={{ display: "grid", gap: 10 }}>
      <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}><PenLine size={15} style={{ verticalAlign: -2 }} /> Write a note, article or news item</h2>
      <div style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))" }}>
        <input className="tk-input" placeholder="Title" maxLength={140} value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} aria-label="Note title" />
        <input className="tk-input" placeholder="Category (Article, News, Notes...)" maxLength={40} list="training-note-cats" value={category} disabled={busy} onChange={(e) => setCategory(e.target.value)} aria-label="Note category" />
        <datalist id="training-note-cats">{cats.map((c: any) => <option key={c} value={c} />)}</datalist>
      </div>
      <textarea className="tk-input" rows={6} placeholder="Write here…" value={body} disabled={busy} onChange={(e) => setBody(e.target.value)} aria-label="Note text" />
      {error && <p className="tk-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <div><button className="tk-btn tk-btn-primary" type="submit" disabled={busy || !title.trim() || !body.trim()}>{busy ? <Loader2 size={14} className="animate-spin" /> : <PenLine size={14} />} Publish</button></div>
    </form>
  );
}

function PdfPage({ doc, n, width, ratio }: any) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(n <= 2);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") { setNear(true); return; }
    const io = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!near || !width) return;
    let task: any, dead = false;
    (async () => {
      const page = await doc.getPage(n);
      if (dead || !canvas.current) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = page.getViewport({ scale: (width / page.getViewport({ scale: 1 }).width) * dpr });
      const c = canvas.current;
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.style.width = `${Math.floor(vp.width / dpr)}px`; c.style.height = `${Math.floor(vp.height / dpr)}px`;
      task = page.render({ canvas: c, canvasContext: c.getContext("2d"), viewport: vp });
      await task.promise;
    })().catch(() => undefined);
    return () => { dead = true; try { task?.cancel(); } catch { /* already finished */ } };
  }, [near, width, doc, n]);
  return (
    <div ref={box} style={{ width, minHeight: Math.round(width * ratio), background: "#fff", margin: "0 auto 10px", boxShadow: "0 2px 10px rgba(0,0,0,.35)" }}>
      <canvas ref={canvas} style={{ display: "block" }} />
    </div>
  );
}

function PdfView({ id }: { id: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<any>(null);
  const [error, setError] = useState("");
  const [width, setWidth] = useState(0);
  const [ratio, setRatio] = useState(1.414);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const set = () => setWidth(Math.max(240, Math.min(el.clientWidth - 24, 1000)));
    set();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    let dead = false, loading: any;
    (async () => {
      const r = await fetch(viewUrl(id), { credentials: "include", headers: { "X-Device-Id": deviceId() } });
      if (!r.ok) throw new Error("open");
      loading = pdfjs.getDocument({ data: new Uint8Array(await r.arrayBuffer()) });
      const d = await loading.promise;
      if (dead) { d.destroy(); return; }
      const v = (await d.getPage(1)).getViewport({ scale: 1 });
      setRatio(v.height / v.width);
      setDoc(d);
    })().catch(() => { if (!dead) setError("This PDF could not be opened. Please try again."); });
    return () => { dead = true; try { loading?.destroy?.(); } catch { /* ignore */ } };
  }, [id]);
  return (
    <div ref={wrap} onContextMenu={(e) => e.preventDefault()} style={{ width: "100%", height: "78vh", overflow: "auto", background: "#525659", padding: "12px 0", WebkitOverflowScrolling: "touch" }}>
      {error && <p style={{ color: "#fff", textAlign: "center", padding: 16 }}>{error}</p>}
      {!error && !doc && <p style={{ color: "#fff", textAlign: "center", padding: 16 }}><Loader2 size={16} className="animate-spin" style={{ verticalAlign: -3 }} /> Opening…</p>}
      {doc && width > 0 && Array.from({ length: doc.numPages }, (_, i) => <PdfPage key={i} doc={doc} n={i + 1} width={width} ratio={ratio} />)}
    </div>
  );
}

function TextView({ id }: { id: number }) {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(viewUrl(id), { credentials: "include", headers: { "X-Device-Id": deviceId() } })
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((t) => live && setText(t))
      .catch(() => live && setText("This file could not be opened."));
    return () => { live = false; };
  }, [id]);
  return <pre style={{ margin: "0 auto", padding: 20, maxWidth: 820, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontFamily: "inherit", fontSize: 15, lineHeight: 1.7, color: "hsl(var(--foreground))" }}>{text ?? "Loading…"}</pre>;
}

function Viewer({ item, onClose }: any) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);
  const block = (e: React.SyntheticEvent) => e.preventDefault();
  const src = viewUrl(item.id);
  return (
    <div role="dialog" aria-modal="true" aria-label={item.title} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,.78)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(1100px, 100%)", maxHeight: "100%", display: "flex", flexDirection: "column", background: "hsl(var(--card))", color: "hsl(var(--foreground))", border: "1px solid hsl(var(--border))", borderRadius: 14, overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderBottom: "1px solid hsl(var(--border))" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.title}</div>
            <div className="tk-muted" style={{ fontSize: 12 }}>{item.category} · {KIND_LABEL[item.kind] ?? item.kind} · View only</div>
          </div>
          <button className="tk-btn" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div style={{ overflow: "auto", flex: 1, background: item.kind === "video" || item.kind === "image" ? "#000" : "hsl(var(--background))", display: "flex", justifyContent: "center" }}>
          {item.kind === "video" && <video src={src} controls autoPlay playsInline preload="metadata" controlsList="nodownload noremoteplayback" disablePictureInPicture onContextMenu={block} style={{ width: "100%", maxHeight: "78vh" }} />}
          {item.kind === "audio" && <div style={{ padding: 32, width: "100%" }}><audio src={src} controls autoPlay preload="metadata" controlsList="nodownload" onContextMenu={block} style={{ width: "100%" }} /></div>}
          {item.kind === "pdf" && <PdfView id={item.id} />}
          {item.kind === "image" && <img src={src} alt={item.title} draggable={false} onContextMenu={block} onDragStart={block} style={{ maxWidth: "100%", maxHeight: "78vh", objectFit: "contain" }} />}
          {item.kind === "text" && <div style={{ width: "100%" }}><TextView id={item.id} /></div>}
        </div>
        {item.description && <p className="tk-muted" style={{ margin: 0, padding: "10px 14px", fontSize: 13 }}>{item.description}</p>}
      </div>
    </div>
  );
}

function EditRow({ item, onClose }: any) {
  const qc = useQueryClient();
  const [f, setF] = useState({ title: item.title, category: item.category, description: item.description });
  const save = useMutation({ mutationFn: () => apiFetch(`/training/files/${item.id}`, { method: "PATCH", body: JSON.stringify(f) }), onSuccess: () => { qc.invalidateQueries({ queryKey: ["training"] }); onClose(); } });
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  return (
    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
      <input className="tk-input" value={f.title} onChange={set("title")} maxLength={140} aria-label="Title" />
      <input className="tk-input" value={f.category} onChange={set("category")} maxLength={40} aria-label="Category" />
      <textarea className="tk-input" rows={2} value={f.description} onChange={set("description")} maxLength={600} aria-label="Description" />
      {save.isError && <p className="tk-error" role="alert" style={{ margin: 0 }}>{(save.error as Error).message}</p>}
      <div style={{ display: "flex", gap: 6 }}><button className="tk-btn tk-btn-primary" disabled={save.isPending || !f.title.trim()} onClick={() => save.mutate()}>Save</button><button className="tk-btn" onClick={onClose}>Cancel</button></div>
    </div>
  );
}

export default function TrainingLibrary() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["training"], queryFn: () => apiFetch<any>("/training") });
  const [open, setOpen] = useState<any>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("");
  const [tab, setTabState] = useState<"videos" | "docs">(() => {
    try { return window.sessionStorage.getItem("training-tab") === "docs" ? "docs" : "videos"; } catch { return "videos"; }
  });
  const setTab = (t: "videos" | "docs") => { setTabState(t); setCat(""); setSearch(""); try { window.sessionStorage.setItem("training-tab", t); } catch { /* ignore */ } };
  const del = useMutation({ mutationFn: (id: number) => apiFetch(`/training/files/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["training"] }) });

  if (q.isLoading) return <div className="tk-page"><Loader2 className="animate-spin" size={18} /></div>;
  if (q.isError) return <div className="tk-page"><p className="tk-error" role="alert">The training library could not be loaded.</p></div>;
  const d = q.data;
  const sec = SECTIONS[tab];
  const mine = d.items.filter((x: any) => sectionOf(x.kind) === tab);
  const count = (t: string) => d.items.filter((x: any) => sectionOf(x.kind) === t && (d.canManage || x.status === "ready")).length;
  const cats = [...new Set(mine.map((x: any) => x.category))].sort();
  const needle = search.trim().toLowerCase();
  const shown = mine.filter((x: any) => (!cat || x.category === cat) && (!needle || `${x.title} ${x.description} ${x.category}`.toLowerCase().includes(needle)));

  return (
    <div className="tk-page" style={{ display: "grid", gap: 12 }}>
      <h1 className="tk-title"><GraduationCap size={20} /> Training Library</h1>
      <p className="tk-muted" style={{ margin: 0 }}>Videos and reading material for the whole team. They open here on the page. Downloading is turned off.</p>
      <div role="tablist" aria-label="Training sections" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {Object.entries(SECTIONS).map(([key, s]: any) => {
          const TabIcon = s.icon;
          return (
            <button key={key} role="tab" aria-selected={tab === key} className={`tk-btn${tab === key ? " tk-btn-primary" : ""}`} onClick={() => setTab(key)}>
              <TabIcon size={15} /> {s.label} ({count(key)})
            </button>
          );
        })}
      </div>
      <p className="tk-muted" style={{ margin: 0, fontSize: 13 }}>{sec.intro}</p>
      {d.canManage && <UploadBox key={tab} section={tab} data={d} onDone={() => qc.invalidateQueries({ queryKey: ["training"] })} />}
      {d.canManage && tab === "docs" && <NoteBox data={d} onDone={() => qc.invalidateQueries({ queryKey: ["training"] })} />}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ position: "relative", flex: "1 1 220px", maxWidth: 360 }}>
          <Search size={14} style={{ position: "absolute", left: 10, top: 11, opacity: .55 }} />
          <input className="tk-input" style={{ paddingLeft: 30 }} placeholder={`Search ${sec.label.toLowerCase()}`} value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search training" />
        </div>
        {["", ...cats].map((c: any) => <button key={c || "all"} className={`tk-btn${cat === c ? " tk-btn-primary" : ""}`} onClick={() => setCat(c)}>{c || "All"}</button>)}
      </div>
      {!mine.length && <p className="tk-muted">{d.canManage ? `${sec.empty} Add the first one above.` : sec.empty}</p>}
      {mine.length > 0 && !shown.length && <p className="tk-muted">Nothing matches.</p>}
      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))" }}>
        {shown.map((x: any) => {
          const Icon = ICON[x.kind] ?? FileText;
          const ready = x.status === "ready";
          return (
            <div key={x.id} className="tk-card tk-detail" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <button type="button" disabled={!ready} onClick={() => setOpen(x)} style={{ all: "unset", cursor: ready ? "pointer" : "default", display: "flex", gap: 10, alignItems: "flex-start" }}>
                <span style={{ flex: "none", width: 42, height: 42, borderRadius: 10, display: "grid", placeItems: "center", background: "hsl(var(--primary) / .12)", color: "hsl(var(--primary))" }}><Icon size={20} /></span>
                <span style={{ minWidth: 0 }}>
                  <strong style={{ display: "block", overflowWrap: "anywhere" }}>{x.title}</strong>
                  <span className="tk-muted" style={{ fontSize: 12 }}>{x.category} · {KIND_LABEL[x.kind] ?? x.kind} · {size(x.size)} · {when(x.createdAt)}</span>
                </span>
              </button>
              {x.description && <p className="tk-muted" style={{ margin: 0, fontSize: 13 }}>{x.description}</p>}
              {!ready && <p className="tk-error" style={{ margin: 0, fontSize: 12 }}>Upload not finished. Delete it and upload again.</p>}
              {ready && <button className="tk-btn tk-btn-primary" onClick={() => setOpen(x)}>{x.kind === "video" ? "Watch" : x.kind === "audio" ? "Listen" : "Open"}</button>}
              {d.canManage && (editing === x.id ? <EditRow item={x} onClose={() => setEditing(null)} /> : (
                <div style={{ display: "flex", gap: 6 }}>
                  <button className="tk-btn" onClick={() => setEditing(x.id)}><Pencil size={13} /> Edit</button>
                  <button className="tk-btn" disabled={del.isPending} onClick={() => { if (window.confirm(`Delete "${x.title}" for everyone?`)) del.mutate(x.id); }}><Trash2 size={13} /> Delete</button>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {del.isError && <p className="tk-error" role="alert">{(del.error as Error).message}</p>}
      {open && <Viewer item={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
