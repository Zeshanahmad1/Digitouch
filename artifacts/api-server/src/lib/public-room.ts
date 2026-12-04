// artifacts/api-server/src/lib/public-room.ts
import { verifyChatToken } from "./support-chat";
import type { Stored } from "../routes/operation";

const clean = (v: unknown) => String(v ?? "").trim();

export type PublicRoomDeps = {
  verifyChatToken?: (token: string) => { ticketId: number } | null;
  listRecords: (entity: "complaint-ticket" | "ticket") => Promise<Stored[]>;
  findTicketByTrackToken?: (token: string) => Promise<number | null>;
};

export async function resolvePublicRoomWith(token: string, deps: PublicRoomDeps): Promise<string | null> {
  const normalized = clean(token);
  if (!normalized) return null;

  const verify = deps.verifyChatToken ?? verifyChatToken;
  const chat = verify(normalized);
  if (chat) return `ticket:${chat.ticketId}`;

  if (/^[a-f0-9]{48}$/i.test(normalized)) {
    const [complaints, tickets] = await Promise.all([
      deps.listRecords("complaint-ticket"),
      deps.listRecords("ticket"),
    ]);
    const c = complaints.find((r) => clean(r.payload.trackToken) === normalized);
    if (c) return `complaint:${c.id}`;
    const t = tickets.find((r) => clean(r.payload.trackToken) === normalized);
    if (t) return `ticket:${t.id}`;
  }

  if (deps.findTicketByTrackToken) {
    try {
      const id = await deps.findTicketByTrackToken(normalized);
      if (id && id > 0) return `ticket:${id}`;
    } catch {
      // ignore unavailable DB table lookup
    }
  }
  return null;
}
