#!/usr/bin/env bash
# Promote / Demote without any popup: direct action + 8-second Undo toast. Run from the workspace root. Safe to run twice.
set -euo pipefail
FE="artifacts/operation-database-system"
[ -f "$FE/src/components/level-control.tsx" ] || { echo "ERROR: $FE not found. cd to the workspace root first."; exit 1; }
[ -f "$FE/src/components/undo-toast.tsx" ] || { echo "ERROR: undo-toast.tsx missing. Run: unzip -o step2-no-popup-pack.zip"; exit 1; }
python3 - "$FE/src/components" <<'PY'
import sys
d = sys.argv[1]
plan = {}   # path -> new text; nothing is written unless EVERY edit matched

def load(name):
    p = f"{d}/{name}"
    return p, open(p, encoding="utf-8").read()

def once(s, old, new, label):
    assert s.count(old) == 1, f"[{label}] expected exactly one match for: {old[:70]!r}"
    return s.replace(old, new)

# ---------------- level-control.tsx (NOC level Promote / Demote) ----------------
p, s = load("level-control.tsx")
if "showUndoToast" in s:
    print("level-control.tsx already updated")
else:
    s = once(s, 'import { apiFetch } from "@/lib/api-fetch";\n', 'import { apiFetch } from "@/lib/api-fetch";\nimport { showInfoToast, showUndoToast } from "@/components/undo-toast";\n', "lc-import")
    s = once(s, '''  const change = useMutation({
    mutationFn: (key) => apiFetch(`/org/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ nocLevel: key, reason: "NOC level changed from the roster" }) }),
    onSuccess: () => { setError(""); void qc.invalidateQueries(); },''', '''  const nameOf = (k) => levels.find((l) => l.key === k)?.name ?? k;
  const undo = async (prevKey) => {
    try {
      await apiFetch(`/org/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ nocLevel: prevKey, reason: "NOC level change undone" }) });
      void qc.invalidateQueries();
      showInfoToast(`Undone: ${member.name} is back to ${nameOf(prevKey)}`);
    } catch (e) { showInfoToast(e?.message || "Could not undo the change.", true); }
  };
  const change = useMutation({
    mutationFn: ({ key }) => apiFetch(`/org/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ nocLevel: key, reason: "NOC level changed from the roster" }) }),
    onSuccess: (_data, v) => {
      setError(""); void qc.invalidateQueries();
      showUndoToast({ title: `${v.verb} ${member.name}`, description: `Now ${nameOf(v.key)}`, onUndo: () => void undo(v.prev) });
    },''', "lc-mutation")
    s = once(s, '''    if (!window.confirm(`${up ? "Promote" : "Demote"} ${member.name} to ${levels.find((l) => l.key === key)?.name}?`)) return;
    setError(""); change.mutate(key);''', '''    setError(""); change.mutate({ key, prev: current, verb: up ? "Promoted" : "Demoted" });''', "lc-go")
    plan[p] = s

# ---------------- layer-bar.tsx (role Promote / Demote + session Promote) ----------------
p, s = load("layer-bar.tsx")
if "showUndoToast" in s:
    print("layer-bar.tsx already updated")
else:
    s = once(s, 'import { apiFetch } from "@/lib/api-fetch";\n', 'import { apiFetch } from "@/lib/api-fetch";\nimport { showInfoToast, showUndoToast } from "@/components/undo-toast";\n', "lb-import")
    s = once(s, '''  const change = useMutation({
    mutationFn: (role: string) => apiFetch<any>(`/org/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ role, reason: "Changed from the Cloud Administrator panel" }) }),
    onSuccess: () => { setError(""); void qc.invalidateQueries(); },''', '''  const undo = async (prevRole: string) => {
    try {
      await apiFetch<any>(`/org/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ role: prevRole, reason: "Role change undone" }) });
      void qc.invalidateQueries();
      showInfoToast(`Undone: ${member.name} is back to ${LABEL[prevRole] ?? prevRole}`);
    } catch (e: any) { showInfoToast(e?.message || "Could not undo the change.", true); }
  };
  const change = useMutation({
    mutationFn: ({ role }: { role: string; prev: string; verb: string }) => apiFetch<any>(`/org/users/${member.id}`, { method: "PATCH", body: JSON.stringify({ role, reason: "Changed from the Cloud Administrator panel" }) }),
    onSuccess: (_data: any, v: { role: string; prev: string; verb: string }) => {
      setError(""); void qc.invalidateQueries();
      showUndoToast({ title: `${v.verb} ${member.name}`, description: `Now ${LABEL[v.role] ?? v.role}`, onUndo: () => void undo(v.prev) });
    },''', "lb-mutation")
    s = once(s, '''    const verb = LADDER.indexOf(role) > idx ? "Promote" : "Demote";
    if (!window.confirm(`${verb} ${member.name} to ${LABEL[role]}?`)) return;
    setError("");
    change.mutate(role);''', '''    const verb = LADDER.indexOf(role) > idx ? "Promoted" : "Demoted";
    setError("");
    change.mutate({ role, prev: current, verb });''', "lb-apply")
    # session Promote: one click (the server still receives the word it expects)
    s = once(s, '''  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
''', "", "lb-state")
    a = s.index("      ) : !typing ? (")
    tail = "      )}\n    </div>\n  );\n}\n\nconst LADDER"
    b = s.index(tail, a) + len("      )}\n")
    s = s[:a] + '''      ) : (
        <button type="button" disabled={layer.promote.isPending} onClick={() => layer.promote.mutate("PROMOTE")} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-extrabold text-primary-foreground hover:opacity-90 disabled:opacity-50">
          {layer.promote.isPending ? <Loader2 size={13} className="animate-spin" /> : <ArrowUp size={13} />} Promote session
        </button>
      )}
''' + s[b:]
    plan[p] = s

# ---------------- user-management.tsx (Promote / Demote one NOC level: already instant, add Undo) ----------------
p, s = load("user-management.tsx")
if "showUndoToast" in s:
    print("user-management.tsx already updated")
else:
    s = once(s, 'import { useMemo, useState } from "react";', 'import { useMemo, useRef, useState } from "react";', "um-react")
    s = once(s, 'import { LevelControl } from "@/components/level-control";\n', 'import { LevelControl } from "@/components/level-control";\nimport { showInfoToast, showUndoToast } from "@/components/undo-toast";\n', "um-import")
    s = once(s, '''  const save = useMutation({
    mutationFn: (override) => {''', '''  const undoRef = useRef(null); // set by Promote / Demote so the success handler can offer Undo
  const save = useMutation({
    mutationFn: (override) => {''', "um-ref")
    s = once(s, '''    onSuccess: () => { void qc.invalidateQueries(); onClose(); },
  });
  const quick = (dir) => {''', '''    onSuccess: () => {
      void qc.invalidateQueries();
      const u = undoRef.current; undoRef.current = null;
      if (u) {
        showUndoToast({
          title: `${u.verb} ${user.name}`,
          description: `Now ${u.nowLabel}`,
          onUndo: () => {
            apiFetch(`/org/users/${user.id}`, { method: "PATCH", body: JSON.stringify({ nocLevel: u.prev.nocLevel, designationId: Number(u.prev.designationId) || 0, reason: "Level change undone" }) })
              .then(() => { void qc.invalidateQueries(); showInfoToast(`Undone: ${user.name} is back to ${u.prevLabel}`); })
              .catch((e) => showInfoToast(e?.message || "Could not undo the change.", true));
          },
        });
      }
      onClose();
    },
  });
  const quick = (dir) => {''', "um-success")
    s = once(s, '''    if (change.nocLevel !== (f.nocLevel ?? "")) save.mutate(change);''', '''    if (change.nocLevel !== (f.nocLevel ?? "")) {
      undoRef.current = { verb: dir === "up" ? "Promoted" : "Demoted", nowLabel: next?.name ?? change.nocLevel, prev: { nocLevel: f.nocLevel ?? "", designationId: f.designationId }, prevLabel: order.find((l) => l.key === f.nocLevel)?.name ?? (f.nocLevel || "the previous level") };
      save.mutate(change);
    }''', "um-quick")
    plan[p] = s

for path, text in plan.items():
    open(path, "w", encoding="utf-8").write(text)
    print("updated", path)
if not plan:
    print("nothing to do")
PY
echo "Done. Next: pnpm --filter @workspace/operation-database-system run check"
