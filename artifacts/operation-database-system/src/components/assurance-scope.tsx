// @ts-nocheck -- loosely typed API payloads (see the note at the top of src/App.tsx)
/**
 * Messaging Assurance: Test scope. Everything that may be tested or shown (numbers, caller IDs, sender IDs, SIMs, endpoints, environments).
 * A table with search, filters, add / bulk add, edit note + expiry, withdraw (one or many) and remove. The server enforces every rule.
 */
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-fetch";
import { Box, Btn, Confirm, Failure, Field, Note, Pill, Choices, day } from "./assurance-ui";

const post = (path: string, body: any = {}) => apiFetch<any>(path, { method: "POST", body: JSON.stringify(body) });
export const KINDS = [
  { id: "msisdn", label: "Test numbers", one: "Test number", sub: "Numbers we may send to or call", hint: "With country code, e.g. 447700900123" },
  { id: "chat", label: "Telegram chats", one: "Telegram chat", sub: "Telegram chats we may message", hint: "Numeric chat id or @username" },
  { id: "callerid", label: "Caller IDs", one: "Caller ID", sub: "Our own numbers shown on calls", hint: "A number the company owns or is licensed to use" },
  { id: "sender", label: "Sender IDs", one: "Sender ID", sub: "Names shown on SMS", hint: "Up to 11 letters or digits" },
  { id: "sim", label: "SIMs", one: "SIM", sub: "SIM cards in test nodes", hint: "ICCID" },
  { id: "endpoint", label: "Endpoints", one: "Endpoint", sub: "API addresses to probe", hint: "https:// address" },
  { id: "environment", label: "Environments", one: "Environment", sub: "Voice / SIP environments", hint: "Approved environment name" },
];
const PAGE = 25;
const state = (a: any) => (a.revoked ? "withdrawn" : a.expiresAt && new Date(a.expiresAt) < new Date() ? "expired" : "active");
const soon = (a: any) => a.expiresAt && state(a) === "active" && new Date(a.expiresAt).getTime() - Date.now() < 7 * 864e5;

export default function ScopeTab() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["assurance-assets"], queryFn: () => apiFetch<any>("/assurance/assets") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["assurance-assets"] });
  const [kind, setKind] = useState("all"); const [st, setSt] = useState("active"); const [search, setSearch] = useState(""); const [page, setPage] = useState(0);
  const [sel, setSel] = useState<number[]>([]); const [editing, setEditing] = useState<number | null>(null); const [draft, setDraft] = useState({ label: "", expiresAt: "" });
  const [addOpen, setAddOpen] = useState(false);
  const edit = useMutation({ mutationFn: (id: number) => post(`/assurance/assets/${id}/edit`, draft), onSuccess: () => { setEditing(null); refresh(); } });
  const withdraw = useMutation({ mutationFn: (ids: number[]) => post("/assurance/assets/withdraw", { ids }), onSuccess: () => { setSel([]); refresh(); } });
  const remove = useMutation({ mutationFn: (id: number) => post(`/assurance/assets/${id}/remove`), onSuccess: refresh });
  const all = q.data?.assets ?? []; const can = q.data?.canEdit;
  const counts = useMemo(() => { const c: any = { all: 0 }; for (const a of all) { if (st !== "all" && state(a) !== st) continue; c.all++; c[a.kind] = (c[a.kind] ?? 0) + 1; } return c; }, [all, st]);
  const rows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return all.filter((a: any) => (kind === "all" || a.kind === kind) && (st === "all" || state(a) === st) && (!s || a.value.toLowerCase().includes(s) || (a.label ?? "").toLowerCase().includes(s) || (a.approvedBy ?? "").toLowerCase().includes(s)));
  }, [all, kind, st, search]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE)); const cur = Math.min(page, pages - 1); const view = rows.slice(cur * PAGE, cur * PAGE + PAGE);
  const selectable = view.filter((a: any) => !a.revoked); const allSel = selectable.length > 0 && selectable.every((a: any) => sel.includes(a.id));
  const toggle = (id: number) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  if (q.isLoading) return <Loader2 className="animate-spin" size={16} />;
  if (q.isError) return <Note tone="bad">Test scope could not be loaded.</Note>;
  return (
    <div className="as-stack">
      <Note>Only items listed here can be tested or shown. Anything else is refused by the server, whatever the screen says. Withdrawing takes effect at once.</Note>
      {can && <AddBox open={addOpen} setOpen={setAddOpen} initialKind={kind === "all" ? "msisdn" : kind} onDone={refresh} />}

      <div className="as-toolbar">
        <div className="as-chips" role="group" aria-label="Type">
          <button type="button" className="as-chip" aria-pressed={kind === "all"} onClick={() => { setKind("all"); setPage(0); }}>All<em>{counts.all}</em></button>
          {KINDS.map((k) => <button key={k.id} type="button" className="as-chip" aria-pressed={kind === k.id} onClick={() => { setKind(k.id); setPage(0); }}>{k.label}<em>{counts[k.id] ?? 0}</em></button>)}
        </div>
      </div>
      <div className="as-toolbar">
        <input className="as-input grow" placeholder="Search value, note or person" aria-label="Search" value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }} />
        <select className="as-input" style={{ width: "auto" }} aria-label="Status" value={st} onChange={(e) => { setSt(e.target.value); setPage(0); setSel([]); }}>
          <option value="active">Active</option><option value="expired">Expired</option><option value="withdrawn">Withdrawn</option><option value="all">All</option>
        </select>
        {can && sel.length > 0 && <Confirm ask={`Withdraw ${sel.length} item(s)? Tests to them stop immediately.`} disabled={withdraw.isPending} onYes={() => withdraw.mutate(sel)}>Withdraw selected ({sel.length})</Confirm>}
      </div>
      <Failure m={withdraw} /><Failure m={remove} />

      <div className="as-table-wrap tk-card tk-table-wrap">
        <table className="as-table tk-table">
          <thead><tr>
            {can && <th style={{ width: 34 }}><input type="checkbox" aria-label="Select all on this page" checked={allSel} onChange={() => setSel(allSel ? sel.filter((id) => !selectable.some((a: any) => a.id === id)) : [...new Set([...sel, ...selectable.map((a: any) => a.id)])])} /></th>}
            <th className="as-hide-sm">Type</th><th>Value</th><th className="as-hide-sm">Note</th><th className="as-hide-sm">Approved by</th><th className="as-hide-sm">Expires</th><th>Status</th>{can && <th />}
          </tr></thead>
          <tbody>
            {view.length === 0 && <tr><td colSpan={can ? 8 : 6}><div className="as-empty">{all.length === 0 ? "Nothing approved yet." : "Nothing matches this filter."}</div></td></tr>}
            {view.map((a: any) => {
              const s = state(a); const k = KINDS.find((x) => x.id === a.kind);
              return (
                <tr key={a.id} className={`${s !== "active" ? "off" : ""} ${sel.includes(a.id) ? "sel" : ""}`}>
                  {can && <td>{!a.revoked && <input type="checkbox" aria-label={`Select ${a.value}`} checked={sel.includes(a.id)} onChange={() => toggle(a.id)} />}</td>}
                  <td className="as-hide-sm"><Pill tone="info">{k?.one ?? a.kind}</Pill></td>
                  <td><span className="as-mono">{a.value}</span><div className="as-show-sm">{editing === a.id && <div style={{ display: "grid", gap: 6, marginBottom: 6 }}><input className="as-input" aria-label="Note" placeholder="Note" maxLength={80} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /><input className="as-input" type="date" aria-label="Expires" value={draft.expiresAt} onChange={(e) => setDraft({ ...draft, expiresAt: e.target.value })} /></div>}<Pill tone="info">{k?.one ?? a.kind}</Pill>{a.label ? <span className="as-sub"> {a.label}</span> : null}{a.expiresAt ? <div className="as-sub">expires {day(a.expiresAt)}</div> : null}</div></td>
                  <td className="as-hide-sm">{editing === a.id ? <input className="as-input" aria-label="Note" maxLength={80} value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} /> : (a.label || <span className="as-sub">-</span>)}</td>
                  <td className="as-hide-sm"><span>{a.approvedBy || "-"}</span><div className="as-sub">{day(a.at)}{a.bulk ? " · bulk" : ""}</div></td>
                  <td className="as-hide-sm">{editing === a.id ? <input className="as-input" type="date" aria-label="Expires" value={draft.expiresAt} onChange={(e) => setDraft({ ...draft, expiresAt: e.target.value })} /> : a.expiresAt ? <>{day(a.expiresAt)} {soon(a) && <Pill tone="warn">soon</Pill>}</> : <span className="as-sub">never</span>}</td>
                  <td>{s === "active" ? <Pill tone="good">Active</Pill> : s === "expired" ? <Pill tone="warn">Expired</Pill> : <Pill>Withdrawn{a.withdrawnBy ? ` · ${a.withdrawnBy}` : ""}</Pill>}</td>
                  {can && <td className="actions">
                    {editing === a.id ? <>
                      <Btn sm kind="primary" disabled={edit.isPending} onClick={() => edit.mutate(a.id)}>{edit.isPending ? "Saving…" : "Save"}</Btn>
                      <Btn sm onClick={() => setEditing(null)}>Cancel</Btn>
                    </> : a.revoked ? (
                      <Confirm sm ask="Remove this withdrawn item from the table? The history stays in the audit trail." disabled={remove.isPending} onYes={() => remove.mutate(a.id)}>Remove</Confirm>
                    ) : <>
                      <Btn sm onClick={() => { setEditing(a.id); setDraft({ label: a.label ?? "", expiresAt: a.expiresAt ? a.expiresAt.slice(0, 10) : "" }); }}>Edit</Btn>
                      <Confirm sm ask={`Withdraw ${a.value}? Tests to it stop immediately.`} disabled={withdraw.isPending} onYes={() => withdraw.mutate([a.id])}>Withdraw</Confirm>
                    </>}
                  </td>}
                </tr>);
            })}
          </tbody>
        </table>
      </div>
      {editing !== null && <Failure m={edit} />}
      {rows.length > PAGE && <div className="as-pager"><span>{cur * PAGE + 1}-{Math.min(rows.length, cur * PAGE + PAGE)} of {rows.length}</span><Btn sm disabled={cur === 0} onClick={() => setPage(cur - 1)}>Previous</Btn><Btn sm disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</Btn></div>}
    </div>
  );
}

function AddBox({ open, setOpen, initialKind, onDone }: any) {
  const [mode, setMode] = useState("one");
  const [f, setF] = useState({ kind: initialKind, value: "", label: "", expiresAt: "" });
  const [bulk, setBulk] = useState(""); const [attested, setAttested] = useState(false);
  const k = KINDS.find((x) => x.id === f.kind);
  const add = useMutation({ mutationFn: () => post("/assurance/assets", f), onSuccess: () => { setF({ ...f, value: "", label: "" }); onDone(); } });
  const many = useMutation({ mutationFn: () => post("/assurance/assets/bulk", { kind: f.kind, values: bulk, label: f.label, expiresAt: f.expiresAt, attested }), onSuccess: () => { setBulk(""); setAttested(false); onDone(); } });
  if (!open) return <div><Btn kind="primary" onClick={() => setOpen(true)}>+ Approve test items</Btn></div>;
  return (
    <Box title="Approve test items" sub="Approved items can be used in campaigns straight away." right={<Btn sm onClick={() => setOpen(false)}>Close</Btn>}
      foot={mode === "one"
        ? <><Btn kind="primary" disabled={add.isPending || !f.value.trim()} onClick={() => add.mutate()}>{add.isPending ? "Saving…" : "Approve"}</Btn><Failure m={add} /></>
        : <><Btn kind="primary" disabled={many.isPending || !bulk.trim() || !attested} onClick={() => many.mutate()}>{many.isPending ? "Saving…" : "Approve all"}</Btn><Failure m={many} />
          {many.data && <span className="as-sub" role="status">{many.data.added} added · {many.data.already} already approved · {many.data.invalid.length} rejected{many.data.invalid.length ? `: ${many.data.invalid.slice(0, 4).map((x: any) => `${x.value} (${x.error})`).join("; ")}` : ""}</span>}</>}>
      <Choices label="What are you approving" value={f.kind} onChange={(id: string) => setF({ ...f, kind: id })} options={KINDS.map((x) => ({ id: x.id, label: x.one, sub: x.sub }))} />
      <Choices label="How" value={mode} onChange={setMode} options={[{ id: "one", label: "One item" }, { id: "many", label: "Many at once", sub: "Paste up to 500" }]} />
      {mode === "one" ? (
        <div className="as-grid">
          <Field label="Value" hint={k?.hint}><input value={f.value} maxLength={200} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
          <Field label="Note (optional)"><input value={f.label} maxLength={80} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
          <Field label="Expires (optional)"><input type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /></Field>
        </div>
      ) : (
        <>
          <Field label="Values" hint="One per line, with country code. Duplicates and invalid lines are reported, not silently dropped."><textarea rows={5} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={"447700900123\n923001234567"} /></Field>
          <div className="as-grid"><Field label="Note (optional)"><input value={f.label} maxLength={80} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field><Field label="Expires (optional)"><input type="date" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /></Field></div>
          <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5 }}><input type="checkbox" checked={attested} onChange={(e) => setAttested(e.target.checked)} style={{ marginTop: 2 }} /> I confirm these items belong to the company (or are licensed to it), or their holders agreed to be tested. This confirmation is recorded with my name.</label>
        </>)}
    </Box>
  );
}
