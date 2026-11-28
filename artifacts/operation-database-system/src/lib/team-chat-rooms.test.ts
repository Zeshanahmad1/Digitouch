import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../App.tsx", import.meta.url), "utf8");

test("Team chat opens on a room picker (Personal, Group, Leaders, NOC, Managers) instead of dumping every conversation at once", () => {
  assert.match(app, /function RoomLobby/);
  assert.match(app, /const \[room, setRoom\] = useState<Room \| null>\(null\)/);
  assert.match(app, /room === null \? \(\s*<RoomLobby/);
  for (const label of ["Personal chat", "Group chat", "Leaders room", "NOC room", "Managers room"]) {
    assert.ok(app.includes(label), `missing room: ${label}`);
  }
});

test("a conversation's room is derived from its kind/category: direct -> personal, tagged channel -> that category, otherwise group", () => {
  assert.match(app, /const roomOf = \(item: any\): Room => \(item\.kind === "direct" \? "personal" : ROOM_CATEGORIES\.includes\(item\.category\) \? item\.category : "group"\)/);
});

test("only a leader can start a Leaders/NOC/Managers room from the chat page, matching the server-side check", () => {
  assert.match(app, /room === "leaders" \|\| room === "noc" \|\| room === "managers"\) && isAdmin/);
  const op = readFileSync(new URL("../../../api-server/src/routes/operation.ts", import.meta.url), "utf8");
  assert.match(op, /if \(category && !isAdminRole\(req\)\)/);
});

test("the member picker for Leaders/NOC/Managers rooms is restricted to the right people", () => {
  const modal = readFileSync(new URL("../components/new-group-modal.tsx", import.meta.url), "utf8");
  assert.match(modal, /eligible\?\: \(p: Person\) => boolean/);
  assert.match(app, /eligible=\{room === "leaders" \? isLeaderPerson : room === "noc" \? isNocPerson : room === "managers" \? isManagerPerson : undefined\}/);
});

test("a back-to-rooms control exists once a room is open", () => {
  assert.match(app, /setRoom\(null\); setSelected\(null\)/);
});
