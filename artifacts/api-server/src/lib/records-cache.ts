/**
 * Short read cache for the generic record store (operation_records). Many pages call records(entity) several times per request and every call reads the
 * WHOLE entity, so with ~100 people on the app the same rows are fetched again and again. This keeps the last result for a very short time.
 *
 *  - TTL is short (default 2 s, RECORDS_CACHE_TTL_MS), so a write made by code that does not call bumpRecords() is visible within seconds
 *  - every write through operation.ts, noc-engine.ts and management.ts calls bumpRecords(entity) and the entity's cache is dropped at once
 *  - a read that started before a write is never stored afterwards (generation check), so a stale result cannot overwrite a fresh state
 *  - concurrent readers of the same entity share ONE database query (single flight)
 *  - callers get their own array copy, so sorting the result in place cannot disturb another request
 *  - RECORDS_CACHE=off turns it off completely
 * Cached entries are capped (RECORDS_CACHE_MAX_ROWS) so a huge entity is never kept in memory; those are read every time as before.
 */
type Entry = { at: number; rows: unknown[] };
const TTL = Math.max(0, Number(process.env.RECORDS_CACHE_TTL_MS ?? 2000) || 0);
const MAX_ROWS = Math.max(0, Number(process.env.RECORDS_CACHE_MAX_ROWS ?? 20000) || 0);
const OFF = process.env.RECORDS_CACHE === "off" || TTL === 0;

const store = new Map<string, Map<string, Entry>>();
const inflight = new Map<string, Promise<unknown[]>>();
const gen = new Map<string, number>();
const stats = { hits: 0, misses: 0, shared: 0, bumps: 0 };

const genOf = (entity: string) => gen.get(entity) ?? 0;

/** Drop everything cached for one entity. Call after any write to it. */
export function bumpRecords(entity: string): void {
  stats.bumps++;
  gen.set(entity, genOf(entity) + 1);
  store.delete(entity);
  for (const k of [...inflight.keys()]) if (k.startsWith(`${entity}\u0000`)) inflight.delete(k);
}

/** Read through the cache. `ns` keeps differently shaped readers of the same entity apart. */
export async function cachedRead<T>(entity: string, ns: string, load: () => Promise<T[]>): Promise<T[]> {
  if (OFF) return load();
  const now = Date.now();
  const hit = store.get(entity)?.get(ns);
  if (hit && now - hit.at < TTL) { stats.hits++; return (hit.rows as T[]).slice(); }
  const key = `${entity}\u0000${ns}`;
  const running = inflight.get(key);
  if (running) { stats.shared++; return ((await running) as T[]).slice(); }
  stats.misses++;
  const g = genOf(entity);
  const p = load().then((rows) => {
    if (genOf(entity) === g && rows.length <= MAX_ROWS) {
      let m = store.get(entity); if (!m) { m = new Map(); store.set(entity, m); }
      m.set(ns, { at: Date.now(), rows });
    }
    return rows as unknown[];
  }).finally(() => { if (inflight.get(key) === p) inflight.delete(key); });
  inflight.set(key, p);
  return ((await p) as T[]).slice();
}

export const recordsCacheStats = () => ({ ...stats, enabled: !OFF, ttlMs: TTL, entities: store.size });
export function clearRecordsCache(): void { store.clear(); inflight.clear(); }
