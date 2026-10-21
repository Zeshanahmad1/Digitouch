// artifacts/api-server/src/routes/realtime.ts
import { Router, type IRouter } from "express";
import { clientCount, subscribe } from "../lib/realtime";

const router: IRouter = Router();
const MAX_CLIENTS = 500;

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
