// artifacts/api-server/src/routes/realtime.ts
import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, ensureTicketSchema, ticketsTable } from "@workspace/db";
import { clientCount, subscribe, subscribePublicRoom } from "../lib/realtime";
import { resolvePublicRoomWith } from "../lib/public-room";
import { records } from "./operation";

const router: IRouter = Router();
export const publicRealtimeRouter: IRouter = Router();
const MAX_CLIENTS = 500;
const clean = (v: unknown) => String(v ?? "").trim();

const publicStreamHits = new Map<string, number[]>();
function publicStreamLimited(ip: string): boolean {
  const now = Date.now();
  const list = (publicStreamHits.get(ip) ?? []).filter((t) => now - t < 60_000);
  list.push(now);
  publicStreamHits.set(ip, list);
  if (publicStreamHits.size > 4000) publicStreamHits.clear();
  return list.length > 30;
}

async function resolvePublicRoom(token: string): Promise<string | null> {
  return resolvePublicRoomWith(token, {
    listRecords: (entity) => records(entity),
    findTicketByTrackToken: async (normalized) => {
      await ensureTicketSchema();
      const [row] = await db
        .select({ id: ticketsTable.id })
        .from(ticketsTable)
        .where(eq(ticketsTable.trackToken, normalized))
        .limit(1);
      return row?.id ?? null;
    },
  });
}

/** GET /public/realtime/:token — token-verified guest SSE stream scoped strictly to one ticket/complaint room. */
publicRealtimeRouter.get("/public/realtime/:token", async (req, res) => {
  if (publicStreamLimited(String(req.ip ?? "anon"))) {
    res.status(429).json({ error: "Too many stream connections" });
    return;
  }
  if (clientCount() >= MAX_CLIENTS) {
    res.status(503).json({ error: "Too many live connections" });
    return;
  }
  const roomKey = await resolvePublicRoom(clean(req.params.token));
  if (!roomKey) {
    res.status(404).json({ error: "Invalid or expired tracking token" });
    return;
  }

  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write("retry: 3000\n\n");
  res.write(`event: ready\ndata: ${JSON.stringify({ room: roomKey })}\n\n`);

  const unsubscribe = subscribePublicRoom(res, roomKey);
  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(heartbeat);
    }
  }, 25_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

/** GET /realtime/stream — authenticated SSE channel (auth runs in the parent router). */
router.get("/realtime/stream", (req, res) => {
  if (clientCount() >= MAX_CLIENTS) {
    res.status(503).json({ error: "Too many live connections" });
    return;
  }
  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no", // keep proxies from buffering the stream
  });
  res.flushHeaders();
  res.write("retry: 3000\n\n");
  res.write(`event: ready\ndata: {}\n\n`);

  const memberId = Number((req as unknown as { member?: { id?: number } }).member?.id ?? 0);
  const unsubscribe = subscribe(res, memberId > 0 ? memberId : undefined);
  // Comment frames keep idle proxies from closing the connection.
  const heartbeat = setInterval(() => {
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(heartbeat);
    }
  }, 25_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

export default router;
