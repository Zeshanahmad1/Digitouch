/**
 * Training Library: pure helpers (no database, no Express) so they can be tested on their own.
 *
 * Files are stored in the record store in fixed-size chunks (CHUNK bytes each, the last one may be shorter),
 * so a big video never has to sit in memory in one piece, and a browser can seek inside it with HTTP Range requests.
 * Only types a browser can show by itself are accepted (video, audio, PDF, pictures, plain text), because
 * everyone except the Cloud Administrator may VIEW a file but never download it.
 */
export const CHUNK = 512 * 1024;
export const FILE_ENTITY = "training-file";
export const chunkEntity = (fileId: number) => `training-chunk-${fileId}`;

export type Kind = "video" | "audio" | "pdf" | "image" | "text";

/** Extension is the authority (the browser-supplied type is only a hint and is never trusted). */
const TYPES: Record<string, { mime: string; kind: Kind }> = {
  mp4: { mime: "video/mp4", kind: "video" }, m4v: { mime: "video/mp4", kind: "video" }, webm: { mime: "video/webm", kind: "video" },
  mov: { mime: "video/mp4", kind: "video" }, ogv: { mime: "video/ogg", kind: "video" },
  mp3: { mime: "audio/mpeg", kind: "audio" }, m4a: { mime: "audio/mp4", kind: "audio" }, wav: { mime: "audio/wav", kind: "audio" }, ogg: { mime: "audio/ogg", kind: "audio" },
  pdf: { mime: "application/pdf", kind: "pdf" },
  png: { mime: "image/png", kind: "image" }, jpg: { mime: "image/jpeg", kind: "image" }, jpeg: { mime: "image/jpeg", kind: "image" },
  gif: { mime: "image/gif", kind: "image" }, webp: { mime: "image/webp", kind: "image" },
  txt: { mime: "text/plain; charset=utf-8", kind: "text" },
};
export const ACCEPTED_EXTENSIONS = Object.keys(TYPES);

export const extOf = (name: string) => (/\.([A-Za-z0-9]{1,5})$/.exec(String(name ?? "").trim())?.[1] ?? "").toLowerCase();
export const typeFor = (fileName: string) => TYPES[extOf(fileName)] ?? null;

const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export type UploadMeta = { title: string; description: string; category: string; fileName: string; mime: string; kind: Kind; size: number; chunks: number };

export function validateUpload(body: unknown, maxBytes: number): { ok: true; value: UploadMeta } | { ok: false; error: string } {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const fileName = clean(b.fileName, 200);
  const t = typeFor(fileName);
  if (!fileName || !t) return { ok: false, error: `This file type cannot be shown online. Use: ${ACCEPTED_EXTENSIONS.join(", ")}. Save PowerPoint or Word files as PDF first.` };
  const size = Number(b.size);
  if (!Number.isInteger(size) || size <= 0) return { ok: false, error: "The file is empty." };
  if (size > maxBytes) return { ok: false, error: `The file is too large. The limit is ${Math.floor(maxBytes / 1024 / 1024)} MB.` };
  const title = clean(b.title, 140) || fileName.replace(/\.[^.]+$/, "");
  return { ok: true, value: { title, description: clean(b.description, 600), category: clean(b.category, 40) || "General", fileName, mime: t.mime, kind: t.kind, size, chunks: Math.ceil(size / CHUNK) } };
}

/** The exact byte length chunk `idx` must have. */
export const chunkLength = (size: number, idx: number) => Math.max(0, Math.min(CHUNK, size - idx * CHUNK));

export type ByteRange = { start: number; end: number };
/**
 * Parses an HTTP Range header ("bytes=a-b", "bytes=a-", "bytes=-n"). Returns null when there is no usable header
 * (send the whole file), "invalid" when it cannot be satisfied (416). An open end is capped to `cap` bytes so one request never reads a whole movie.
 */
export function parseRange(header: unknown, size: number, cap: number): ByteRange | "invalid" | null {
  const h = String(header ?? "").trim();
  if (!h) return null;
  const m = /^bytes=(\d*)-(\d*)$/i.exec(h);
  if (!m || (m[1] === "" && m[2] === "")) return null;
  let start: number, end: number;
  if (m[1] === "") { const n = Number(m[2]); if (!(n > 0)) return "invalid"; start = Math.max(0, size - n); end = size - 1; }
  else { start = Number(m[1]); end = m[2] === "" ? size - 1 : Number(m[2]); }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= size || end < start) return "invalid";
  end = Math.min(end, size - 1, start + cap - 1);
  return { start, end };
}

/** First and last chunk numbers that cover a byte range. */
export const chunkSpan = (r: ByteRange) => ({ first: Math.floor(r.start / CHUNK), last: Math.floor(r.end / CHUNK) });
