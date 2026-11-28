/**
 * Smaller API answers: gzips JSON responses (res.json) of 1 KB or more for browsers that ask for it (Accept-Encoding: gzip).
 * Uses Node's built-in zlib, so there is no new package. Only res.json() is touched: live streams (res.write), file and PDF downloads,
 * and anything already encoded are left exactly as they were. A weak ETag is added so a repeat request answers 304 with no body.
 */
import { createHash } from "node:crypto";
import { gzip } from "node:zlib";
import type { NextFunction, Request, Response } from "express";

export const MIN_BYTES = 1024;
export const MAX_BYTES = 12 * 1024 * 1024; // very large answers are sent as they are rather than held in memory twice

/** True when the browser accepts gzip (an explicit q=0 means "no"). */
export function wantsGzip(header: string | string[] | undefined): boolean {
  const text = Array.isArray(header) ? header.join(",") : header ?? "";
  for (const part of text.split(",")) {
    const [name, ...params] = part.trim().split(";");
    if (name.trim().toLowerCase() !== "gzip" && name.trim() !== "*") continue;
    const q = params.map((p) => p.trim()).find((p) => p.toLowerCase().startsWith("q="));
    if (q === undefined) return true;
    const n = Number(q.slice(2));
    return Number.isFinite(n) && n > 0;
  }
  return false;
}

export function gzipJson() {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!wantsGzip(req.headers["accept-encoding"])) { next(); return; }
    const original = res.json.bind(res) as (body?: unknown) => Response;
    res.json = ((body?: unknown): Response => {
      if (res.headersSent || res.getHeader("Content-Encoding")) return original(body);
      let text: string | undefined;
      try { text = JSON.stringify(body); } catch { return original(body); }
      if (text === undefined) return original(body);
      const raw = Buffer.from(text, "utf8");
      if (raw.length < MIN_BYTES || raw.length > MAX_BYTES) return original(body);
      res.vary("Accept-Encoding");
      gzip(raw, { level: 5 }, (err, packed) => {
        if (err || res.headersSent) { if (!res.headersSent) { res.type("application/json"); res.end(raw); } return; }
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.setHeader("Content-Encoding", "gzip");
        res.setHeader("ETag", `W/"${createHash("sha1").update(packed).digest("base64url").slice(0, 27)}"`);
        if (req.fresh) { res.removeHeader("Content-Encoding"); res.removeHeader("Content-Type"); res.status(304).end(); return; }
        res.setHeader("Content-Length", String(packed.length));
        res.end(packed);
      });
      return res;
    }) as typeof res.json;
    next();
  };
}
