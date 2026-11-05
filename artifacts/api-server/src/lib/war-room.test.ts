import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { canPost, canView, durationLabel, mayAssign, mayChangeStatus, ownerOf, parseLinks, statusOf, timesOf, validatePost, validateRoom } from "./war-room.ts";

test("validateRoom and links", () => {
  assert.ok(validateRoom({ title: "SMS delays on route A", severity: "p1", summary: "Delivery rate fell to 40%", links: [{ kind: "alarm", id: 3 }, { kind: "alarm", id: 3 }] }).ok);
  assert.equal(validateRoom({ title: "x", severity: "P1", summary: "long enough summary" }).ok, false);
  assert.equal(validateRoom({ title: "Valid title", severity: "P9", summary: "long enough summary" }).ok, false);
  assert.equal(validateRoom({ title: "Valid title", severity: "P2", summary: "short" }).ok, false);
  const l = parseLinks([{ kind: "alarm", id: 3 }, { kind: "alarm", id: 3 }, { kind: "ticket", id: 4 }]); assert.ok(l.ok && l.value.length === 2);
  assert.equal(parseLinks([{ kind: "x", id: 1 }]).ok, false); assert.equal(parseLinks([{ kind: "alarm", id: -1 }]).ok, false);
  assert.equal(parseLinks(Array.from({ length: 21 }, (_, i) => ({ kind: "alarm", id: i + 1 }))).ok, false);
});
test("posts: only update, action, decision", () => {
  assert.ok(validatePost({ type: "decision", text: "Switch to vendor B" }).ok);
  assert.equal(validatePost({ type: "resolved", text: "sneaky" }).ok, false);
  assert.equal(validatePost({ text: "ab" }).ok, false);
});
test("status is derived from the newest status event; reopening works", () => {
  assert.equal(statusOf([]), "open");
  assert.equal(statusOf([{ id: 1, type: "update" }, { id: 2, type: "mitigated" }]), "mitigated");
  assert.equal(statusOf([{ id: 3, type: "resolved" }, { id: 2, type: "mitigated" }]), "resolved");
  assert.equal(statusOf([{ id: 4, type: "reopened" }, { id: 3, type: "resolved" }]), "open");
});
test("owner and who may change things", () => {
  const head = { openedById: 5, openedBy: "A" };
  assert.deepEqual(ownerOf(head, []), { id: 5, name: "A" });
  assert.deepEqual(ownerOf(head, [{ id: 1, type: "owner", ownerId: 9, ownerName: "B" }, { id: 2, type: "owner", ownerId: 7, ownerName: "C" }]), { id: 7, name: "C" });
  assert.ok(mayChangeStatus("member", 5, 5, "open", "mitigated").ok);
  assert.equal(mayChangeStatus("member", 6, 5, "open", "mitigated").ok, false);
  assert.ok(mayChangeStatus("admin", 6, 5, "open", "mitigated").ok);
  assert.equal(mayChangeStatus("ceo", 5, 5, "open", "mitigated").ok, false);
  assert.equal(mayChangeStatus("admin", 5, 5, "resolved", "resolved").ok, false);
  assert.equal(mayChangeStatus("admin", 5, 5, "open", "reopened").ok, false);
  assert.equal(mayAssign("member", 6, 5).ok, false); assert.ok(mayAssign("member", 5, 5).ok);
  assert.ok(canView("ceo") && !canPost("ceo") && !canView("read_only_member"));
});
test("times", () => {
  const t = timesOf("2026-11-05T10:00:00Z", [{ id: 1, type: "mitigated", at: "2026-11-05T10:20:00Z" }, { id: 2, type: "resolved", at: "2026-11-05T11:30:00Z" }, { id: 3, type: "reopened", at: "2026-11-05T11:40:00Z" }]);
  assert.equal(t.toMitigateMin, 20); assert.equal(t.resolvedAt, null);
  assert.equal(timesOf("2026-11-05T10:00:00Z", [{ id: 2, type: "resolved", at: "2026-11-05T11:30:00Z" }]).toResolveMin, 90);
  assert.equal(durationLabel(90), "1 h 30 min"); assert.equal(durationLabel(null), "-");
});
test("routes are append-only", () => {
  const r = readFileSync(new URL("../routes/war-room.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.ok(!/(?<![.\w])(update|remove|deleteRow|saveRow)\s*\(/.test(r));
  assert.ok(!/import \{[^}]*\b(update|remove|deleteRow|saveRow)\b[^}]*\} from "\.\/operation"/.test(r));
});
