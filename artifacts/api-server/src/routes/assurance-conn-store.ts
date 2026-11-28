/**
 * Messaging Assurance: saved provider connections, storage side. Append-only rows (a change is a newer row; the newest wins), so nothing is overwritten.
 * Tokens are sealed (AES-256-GCM) before they are stored and are never returned to the browser: only a hint like "••••1234".
 */
import { randomBytes } from "node:crypto";
import { create, records } from "./operation";
import { clean } from "./assurance-core";
import { hint, open, seal } from "../lib/assurance-vault";
import { KIND_META, envFor, webhookPath, type ConnKind, type ConnView } from "../lib/assurance-connections";

export const CONN = "assurance-connection";
export const CONN_EVT = "assurance-connection-evt";
const num = (v: unknown) => Number(v) || 0;

type Row = { id: number; payload: Record<string, unknown> };
export type ConnFull = { view: ConnView; deleted: boolean; tokenEnc: string; webhookEnc: string; bodyTemplate: string };

export async function loadConnections(): Promise<ConnFull[]> {
  const [rows, evs] = await Promise.all([records(CONN), records(CONN_EVT)]);
  const latest = new Map<number, Row>();
  for (const r of [...rows].sort((a, b) => a.id - b.id)) latest.set(num(r.payload.revisionOf) || r.id, r);
  const byConn = new Map<number, Row[]>();
  for (const e of [...evs].sort((a, b) => a.id - b.id)) { const k = num(e.payload.connectionId); (byConn.get(k) ?? byConn.set(k, []).get(k)!).push(e); }
  return rows.filter((r) => !r.payload.revisionOf).sort((a, b) => a.id - b.id).map((root) => {
    const p = latest.get(root.id)!.payload; const ev = byConn.get(root.id) ?? [];
    const last = (t: string) => [...ev].reverse().find((x) => x.payload.type === t);
    const dis = last("disabled"), en = last("enabled"), del = last("deleted"), tested = last("tested");
    const kind = clean(p.kind) as ConnKind;
    const view: ConnView = {
      id: root.id, ownerType: p.ownerType === "company" ? "company" : "user", ownerId: num(p.ownerId), ownerName: clean(p.ownerName), kind, channel: KIND_META[kind]?.channel ?? "sms",
      label: clean(p.label), apiUrl: clean(p.apiUrl, 500), senderId: clean(p.senderId), hasBody: Boolean(clean(p.bodyTemplate, 2000)), accountSid: clean(p.accountSid),
      tokenHint: clean(p.tokenHint, 20), enabled: !del && (!dis || Boolean(en && en.id > dis.id)),
      status: tested ? (tested.payload.ok === true ? "connected" : "failed") : "not_tested", lastTestAt: clean(tested?.payload.at), lastTestDetail: clean(tested?.payload.detail, 300),
      webhookPath: webhookPath(kind, root.id), createdAt: clean(root.payload.createdAt),
    };
    return { view, deleted: Boolean(del), tokenEnc: clean(p.tokenEnc, 2000), webhookEnc: clean(p.webhookEnc, 2000), bodyTemplate: clean(p.bodyTemplate, 2000) };
  });
}
export const visibleList = async () => (await loadConnections()).filter((c) => !c.deleted).map((c) => c.view);

export async function connEvent(connectionId: number, type: "disabled" | "enabled" | "deleted" | "tested" | "webhook_rotated", by: string, extra: Record<string, unknown> = {}) {
  await create(CONN_EVT, { connectionId, type, by, at: new Date().toISOString(), ...extra });
}

export const newWebhookToken = () => randomBytes(24).toString("hex");

/** The decrypted material for one SEND. Null when the provider is gone, deleted, or the vault key is missing or wrong. */
export async function getConnectionForUse(id: number, publicUrl = String(process.env.PUBLIC_APP_URL ?? "")): Promise<{ view: ConnView; env: Record<string, string>; token: string; webhookToken: string } | null> {
  const c = (await loadConnections()).find((x) => x.view.id === id && !x.deleted);
  if (!c) return null;
  const token = open(c.tokenEnc);
  if (!token) return null;
  const webhookToken = open(c.webhookEnc) ?? "";
  return { view: c.view, token, webhookToken, env: envFor(c.view.kind, { apiUrl: c.view.apiUrl, bodyTemplate: c.bodyTemplate, accountSid: c.view.accountSid }, token, { publicUrl, connectionId: c.view.id }) };
}
export { seal, hint };
