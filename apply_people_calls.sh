#!/usr/bin/env bash
# People list, private 1-to-1 chat, typing + ticks, channels, voice calls, mobile verification, text size / sidebar accent.
# Patches ONLY small spots of existing files; every other change is a new file. Run from the workspace root. Safe to run twice.
set -euo pipefail
BE="artifacts/api-server/src"; FE="artifacts/operation-database-system/src"
[ -f "$BE/routes/operation.ts" ] && [ -f "$FE/App.tsx" ] || { echo "ERROR: run this from the workspace root (the folder that contains artifacts/)."; exit 1; }
for f in "$BE/lib/people-chat.ts" "$BE/routes/people.ts" "$FE/components/comm-dock.tsx" "$FE/components/people-sidebar.tsx" "$FE/lib/ui-prefs.ts"; do
  [ -f "$f" ] || { echo "ERROR: $f is missing. Run: unzip -o step4-people-calls-pack.zip"; exit 1; }
done
python3 - "$BE" "$FE" <<'PY'
import sys
BE, FE = sys.argv[1:3]
plan = {}
def load(p):
    return plan.get(p) if p in plan else open(p, encoding="utf-8").read()
def put(p, s): plan[p] = s
def once(p, old, new, label):
    s = load(p)
    assert s.count(old) == 1, f"[{label}] expected exactly one match in {p}: {old[:70]!r}"
    put(p, s.replace(old, new))

# ------------------------------------------------------------- backend
p = f"{BE}/lib/realtime.ts"
if "publishTo" not in load(p):
    once(p, '  | { type: "complaint-alert"; ref: string; subject: string; requesterType: string; requesterName: string; priority: string; soundRoles: string[] };\n',
'''  | { type: "complaint-alert"; ref: string; subject: string; requesterType: string; requesterName: string; priority: string; soundRoles: string[] }
  // Private events (sent with publishTo, to named people only)
  | { type: "typing"; conversationId: number; memberId: number; name: string }
  | { type: "chat-status"; conversationId: number; status: "delivered" | "read"; by: number }
  | { type: "call"; callId: string; conversationId: number; from: number; fromName: string; signal: "invite" | "accept" | "reject" | "offer" | "answer" | "candidate" | "end"; sdp?: string; candidate?: Record<string, unknown>; reason?: string }
  // Broadcast, no private content
  | { type: "presence"; memberId: number; statusPreset: string; statusText: string }
  | { type: "channels-changed" };
''', "rt-types")
    once(p, '''const clients = new Set<Response>();

export function subscribe(res: Response): () => void {
  clients.add(res);
  return () => clients.delete(res);
}
''', '''const clients = new Set<Response>();
/** Which team member owns each connection (only set when the stream route knows who is connected). */
const owners = new Map<Response, number>();

export function subscribe(res: Response, memberId?: number): () => void {
  clients.add(res);
  if (memberId && memberId > 0) owners.set(res, memberId);
  return () => {
    clients.delete(res);
    owners.delete(res);
  };
}

/** Sends an event ONLY to the connections of the named team members (private chat, typing, call signalling). */
export function publishTo(memberIds: readonly number[], event: RealtimeEvent): void {
  const want = new Set(memberIds);
  const frame = `event: ${event.type}\\ndata: ${JSON.stringify(event)}\\n\\n`;
  for (const [res, id] of owners) {
    if (!want.has(id)) continue;
    try {
      res.write(frame);
    } catch {
      clients.delete(res);
      owners.delete(res);
    }
  }
}

/** Is this person connected right now (any browser tab)? */
export function isConnected(memberId: number): boolean {
  for (const id of owners.values()) if (id === memberId) return true;
  return false;
}
''', "rt-subscribe")

p = f"{BE}/routes/realtime.ts"
if "memberId" not in load(p):
    once(p, "  const unsubscribe = subscribe(res);\n",
         "  const memberId = Number((req as unknown as { member?: { id?: number } }).member?.id ?? 0);\n  const unsubscribe = subscribe(res, memberId > 0 ? memberId : undefined);\n", "rt-route")

p = f"{BE}/routes/operation.ts"
if "canViewNewKinds" not in load(p):
    once(p, 'import { isTeamWideGroup, validMemberIds } from "../lib/chat-access";\n',
         'import { isTeamWideGroup, validMemberIds } from "../lib/chat-access";\nimport { canViewNewKinds } from "../lib/people-chat";\n', "op-import")
    once(p, "export function canViewConversation(conversation: Stored, member: Stored): boolean {\n  const role",
'''export function canViewConversation(conversation: Stored, member: Stored): boolean {
  // Private 1-to-1 chats and channels have their own rules (people-chat.ts): roles do not widen access to them.
  const special = canViewNewKinds({ kind: conversation.payload.kind, visibility: conversation.payload.visibility, memberIds: conversation.payload.memberIds }, member.id);
  if (special !== null) return special;
  const role''', "op-can-view")
    once(p, "async function markConversationDelivered(", "export async function markConversationDelivered(", "op-export")

p = f"{BE}/routes/index.ts"
if "peopleRouter" not in load(p):
    once(p, 'import liveSourcesRouter from "./live-sources";\n', 'import liveSourcesRouter from "./live-sources";\nimport peopleRouter from "./people";\n', "idx-import")
    once(p, "router.use(liveSourcesRouter);\n", "router.use(liveSourcesRouter);\n// People, private chat, channels, calls, mobile verification: after the operation router, so sign-in is required.\nrouter.use(peopleRouter);\n", "idx-use")

# ------------------------------------------------------------- frontend
p = f"{FE}/App.tsx"
if "PeopleSidebar" not in load(p):
    once(p, 'import SettingsCenter from "./components/settings-center";\n',
         'import SettingsCenter from "./components/settings-center";\nimport { PeopleSidebar } from "./components/people-sidebar";\nimport { CommunicationsDock } from "./components/comm-dock";\n', "app-import")
    once(p, '        </nav>\n        <div className="sb-sidebar-status">', '        </nav>\n        <PeopleSidebar />\n        <div className="sb-sidebar-status">', "app-sidebar")
    once(p, '      {mobileOpen && (\n        <button\n          type="button"\n          aria-label="Close navigation menu"', '      <CommunicationsDock />\n      {mobileOpen && (\n        <button\n          type="button"\n          aria-label="Close navigation menu"', "app-dock")

p = f"{FE}/main.tsx"
if "applyUiPrefs" not in load(p):
    once(p, "import './index.css';\n", "import './index.css';\nimport { applyUiPrefs, readUiPrefs } from '@/lib/ui-prefs';\n", "main-import")
    once(p, "createRoot(document.getElementById('root')!, {", "applyUiPrefs(readUiPrefs());\n\ncreateRoot(document.getElementById('root')!, {", "main-apply")

p = f"{FE}/components/settings-center.tsx"
if "MobileVerification" not in load(p):
    once(p, 'import { ProfileEditor } from "@/components/profile-editor";\n', 'import { ProfileEditor } from "@/components/profile-editor";\nimport { MobileVerification } from "@/components/verify-mobile";\nimport { UiPrefsControls } from "@/components/ui-prefs-controls";\n', "set-import")
    once(p, '                Account security indicators and session preferences.\n              </p>\n', '                Account security indicators and session preferences.\n              </p>\n              <MobileVerification />\n', "set-security")
    once(p, '              <div className="mt-4 rounded-xl border border-primary/15 bg-primary/[.04] p-3 text-xs text-muted-foreground">\n                Current preference:', '              <UiPrefsControls />\n              <div className="mt-4 rounded-xl border border-primary/15 bg-primary/[.04] p-3 text-xs text-muted-foreground">\n                Current preference:', "set-appearance")

p = f"{FE}/index.css"
MARK = "/* sidebar accent colours (Settings > Appearance) */"
if MARK not in load(p):
    css = load(p).rstrip("\n") + f'''

{MARK}
:root[data-sidebar-accent="blue"] .sb-sidebar {{ --sidebar-primary: 217 91% 62%; --sidebar-accent: 217 38% 24%; --sidebar-ring: 217 91% 62%; }}
:root[data-sidebar-accent="violet"] .sb-sidebar {{ --sidebar-primary: 262 83% 70%; --sidebar-accent: 262 30% 26%; --sidebar-ring: 262 83% 70%; }}
:root[data-sidebar-accent="rose"] .sb-sidebar {{ --sidebar-primary: 346 80% 64%; --sidebar-accent: 346 28% 25%; --sidebar-ring: 346 80% 64%; }}
:root[data-sidebar-accent="amber"] .sb-sidebar {{ --sidebar-primary: 38 92% 58%; --sidebar-accent: 38 30% 23%; --sidebar-ring: 38 92% 58%; }}
:root[data-sidebar-accent="slate"] .sb-sidebar {{ --sidebar-primary: 215 22% 68%; --sidebar-accent: 215 16% 26%; --sidebar-ring: 215 22% 68%; }}
:root[data-sidebar-accent] .sb-brand-mark {{ box-shadow: 0 4px 12px hsl(var(--sidebar-primary) / .22); }}
'''
    put(p, css)

for path, text in plan.items():
    open(path, "w", encoding="utf-8").write(text)
    print("updated", path)
if not plan:
    print("nothing to do (already applied)")
PY
echo "Done. Next: typecheck, tests, build (see chat)."
