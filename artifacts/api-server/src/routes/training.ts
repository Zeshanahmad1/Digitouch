/**
 * Training Library: videos, PDFs, pictures, audio and text notes for the whole team.
 *
 *   GET    /training                          every signed-in member: the list (ready files; the Cloud Administrator also sees unfinished uploads)
 *   GET    /training/files/:id/view           every signed-in member: streams the file inline (HTTP Range, so videos can seek). There is NO download link.
 *   POST   /training/files                    Cloud Administrator: starts an upload { title, description, category, fileName, size }
 *   PUT    /training/files/:id/chunks/:idx    Cloud Administrator: one raw chunk (application/octet-stream), in order, safe to repeat
 *   POST   /training/files/:id/complete       Cloud Administrator: checks all chunks arrived and publishes the file
 *   PATCH  /training/files/:id                Cloud Administrator: title, description, category
 *   DELETE /training/files/:id                Cloud Administrator: removes the file and its chunks
 *
 * Storage: the record store (no new table). Each file is one `training-file` row plus `training-chunk-<id>` rows of 512 KB.
 * Limit per file: TRAINING_MAX_MB (default 300).
 */
import express, { Router, type IRouter, type Request, type Response } from "express";
import { asc, eq, sql } from "drizzle-orm";
import { db, operationRecordsTable } from "@workspace/db";
import { deleteRow, getRow, insertRow, rows, saveRow, type Payload } from "../lib/noc-engine";
import { activity, type Stored } from "./operation";
import { CHUNK, FILE_ENTITY, chunkEntity, chunkLength, chunkSpan, parseRange, typeFor, validateUpload } from "../lib/training";

const router: IRouter = Router();
const clean = (v: unknown) => String(v ?? "").trim();
const memberOf = (req: Request) => (req as Request & { member?: Stored }).member;
const nameOf = (req: Request) => clean(memberOf(req)?.payload.name) || "Cloud Administrator";
/** Full Training Library access (view, search, upload, download, organize, edit, manage): the Cloud Administrator, CEO, Director Operations and HR Manager. No other privilege comes with it. */
const LIBRARY_MANAGERS = new Set(["superadmin", "ceo", "director", "hr_manager"]);
const isCloud = (req: Request) => LIBRARY_MANAGERS.has(clean(memberOf(req)?.payload.role));
const asInt = (v: unknown) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n >= 0 ? n : -1; };
const maxBytes = () => { const mb = Number(process.env.TRAINING_MAX_MB); return (Number.isFinite(mb) && mb > 0 ? mb : 300) * 1024 * 1024; };
const notFound = (res: Response) => { res.status(404).json({ error: "Not found" }); };
const requireCloud = (req: Request, res: Response) => { if (isCloud(req)) return true; notFound(res); return false; };
/** Largest slice sent for one open-ended Range request, so a single request never reads a whole movie. */
const RANGE_CAP = 4 * 1024 * 1024;

const view = (r: { id: number; payload: Payload; createdAt: Date }) => ({
  id: r.id, title: clean(r.payload.title), description: clean(r.payload.description), category: clean(r.payload.category) || "General",
  fileName: clean(r.payload.fileName), kind: clean(r.payload.kind), size: Number(r.payload.size) || 0, status: clean(r.payload.status),
  uploadedBy: clean(r.payload.uploadedBy), createdAt: r.createdAt.toISOString(),
});

const chunkCount = async (fileId: number) => {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(operationRecordsTable).where(eq(operationRecordsTable.entity, chunkEntity(fileId)));
  return Number(r?.n ?? 0);
};
const readChunk = async (fileId: number, idx: number): Promise<Buffer | null> => {
  const [r] = await db.select({ payload: operationRecordsTable.payload }).from(operationRecordsTable)
    .where(eq(operationRecordsTable.entity, chunkEntity(fileId))).orderBy(asc(operationRecordsTable.id)).limit(1).offset(idx);
  const data = (r?.payload as Payload | undefined)?.data;
  return typeof data === "string" ? Buffer.from(data, "base64") : null;
};
/** One upload step at a time per file, so a repeated request can never store the same chunk twice. */
const locks = new Map<number, Promise<unknown>>();
const serial = <T,>(id: number, job: () => Promise<T>): Promise<T> => {
  const run = (locks.get(id) ?? Promise.resolve()).catch(() => undefined).then(job);
  locks.set(id, run);
  void run.finally(() => { if (locks.get(id) === run) locks.delete(id); }).catch(() => undefined);
  return run;
};

router.get("/training", async (req, res): Promise<void> => {
  const cloud = isCloud(req);
  const list = (await rows(FILE_ENTITY)).filter((r) => cloud || clean(r.payload.status) === "ready").map(view);
  res.set("Cache-Control", "no-store");
  res.json({ canManage: cloud, maxMb: Math.floor(maxBytes() / 1024 / 1024), chunkSize: CHUNK, items: list });
});

router.get("/training/files/:id/view", async (req, res): Promise<void> => {
  const id = asInt(req.params.id);
  const file = id > 0 ? await getRow(FILE_ENTITY, id) : undefined;
  if (!file || (clean(file.payload.status) !== "ready" && !isCloud(req))) { notFound(res); return; }
  const type = typeFor(clean(file.payload.fileName));
  const size = Number(file.payload.size) || 0;
  if (!type || size <= 0) { notFound(res); return; }
  const range = parseRange(req.headers.range, size, RANGE_CAP);
  if (range === "invalid") { res.status(416).set("Content-Range", `bytes */${size}`).end(); return; }
  // No Range header (a PDF, a picture, a note): the whole file goes out as a normal 200, streamed part by part, so every browser can open it.
  // A Range header (video and audio, including Safari) gets a 206 slice, capped so one request never reads a whole movie.
  const part = range ?? { start: 0, end: size - 1 };
  res.status(range ? 206 : 200);
  res.set({
    "Content-Type": type.mime, "Accept-Ranges": "bytes", "Content-Length": String(part.end - part.start + 1),
    "Content-Disposition": "inline", "Cache-Control": "private, no-cache", "X-Content-Type-Options": "nosniff",
  });
  if (res.statusCode === 206) res.set("Content-Range", `bytes ${part.start}-${part.end}/${size}`);
  const { first, last } = chunkSpan(part);
  for (let i = first; i <= last; i++) {
    if (res.destroyed) return;
    const buf = await readChunk(id, i);
    if (!buf || buf.length !== chunkLength(size, i)) { res.destroy(); return; }
    const from = i === first ? part.start - i * CHUNK : 0;
    const to = i === last ? part.end - i * CHUNK + 1 : buf.length;
    if (!res.write(buf.subarray(from, to))) await new Promise<void>((ok) => res.once("drain", ok).once("close", ok));
  }
  res.end();
});

router.post("/training/files", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const v = validateUpload(req.body, maxBytes());
  if (!v.ok) { res.status(400).json({ error: v.error }); return; }
  const row = await insertRow(FILE_ENTITY, { ...v.value, status: "uploading", uploadedBy: nameOf(req) });
  res.status(201).json({ id: row.id, chunkSize: CHUNK, chunks: v.value.chunks });
});

router.put("/training/files/:id/chunks/:idx", express.raw({ type: "application/octet-stream", limit: "1mb" }), async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const id = asInt(req.params.id), idx = asInt(req.params.idx);
  const file = id > 0 ? await getRow(FILE_ENTITY, id) : undefined;
  if (!file || clean(file.payload.status) !== "uploading") { res.status(404).json({ error: "This upload is not open." }); return; }
  const size = Number(file.payload.size), chunks = Number(file.payload.chunks);
  const body = Buffer.isBuffer(req.body) ? req.body : null;
  if (idx < 0 || idx >= chunks || !body || body.length !== chunkLength(size, idx)) { res.status(400).json({ error: "The chunk has the wrong size." }); return; }
  const result = await serial(id, async () => {
    const have = await chunkCount(id);
    if (idx < have) return { ok: true as const, received: have };
    if (idx > have) return { ok: false as const, expected: have };
    await insertRow(chunkEntity(id), { data: body.toString("base64") });
    return { ok: true as const, received: have + 1 };
  });
  if (!result.ok) { res.status(409).json({ error: "A chunk is missing.", expected: result.expected }); return; }
  res.json({ received: result.received });
});

router.post("/training/files/:id/complete", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const id = asInt(req.params.id);
  const file = id > 0 ? await getRow(FILE_ENTITY, id) : undefined;
  if (!file) { notFound(res); return; }
  if (clean(file.payload.status) === "ready") { res.json({ id }); return; }
  const have = await serial(id, () => chunkCount(id));
  if (have !== Number(file.payload.chunks)) { res.status(409).json({ error: `Only ${have} of ${file.payload.chunks} parts arrived. Upload again.`, expected: have }); return; }
  await saveRow(FILE_ENTITY, id, { ...file.payload, status: "ready", readyAt: new Date().toISOString() });
  await activity("Training file added", "training", `${nameOf(req)}: ${clean(file.payload.title)}`.slice(0, 200)).catch(() => undefined);
  res.json({ id });
});

router.patch("/training/files/:id", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const id = asInt(req.params.id);
  const file = id > 0 ? await getRow(FILE_ENTITY, id) : undefined;
  if (!file) { notFound(res); return; }
  const b = (req.body ?? {}) as Record<string, unknown>;
  const text = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  const title = text(b.title, 140);
  if (!title) { res.status(400).json({ error: "The title cannot be empty." }); return; }
  await saveRow(FILE_ENTITY, id, { ...file.payload, title, description: text(b.description, 600), category: text(b.category, 40) || "General" });
  res.json({ id });
});

router.delete("/training/files/:id", async (req, res): Promise<void> => {
  if (!requireCloud(req, res)) return;
  const id = asInt(req.params.id);
  const file = id > 0 ? await getRow(FILE_ENTITY, id) : undefined;
  if (!file) { notFound(res); return; }
  await serial(id, async () => {
    await db.delete(operationRecordsTable).where(eq(operationRecordsTable.entity, chunkEntity(id)));
    await deleteRow(FILE_ENTITY, id);
  });
  await activity("Training file removed", "training", `${nameOf(req)}: ${clean(file.payload.title)}`.slice(0, 200)).catch(() => undefined);
  res.json({ ok: true });
});

export default router;
