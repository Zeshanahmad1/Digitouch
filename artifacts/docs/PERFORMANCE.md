# Speed for about 100 users (Phase 10, block 1)

Problem found: every `records(entity)` call read the whole entity from the database, and pages call it several times per request.

What changed
- `lib/records-cache.ts`: 2-second read cache per entity, shared by operation.ts, noc-engine.ts and management.ts. Every write through them drops the entity's cache at once; concurrent readers share one query; a read that began before a write is never stored. `RECORDS_CACHE=off` disables it; `RECORDS_CACHE_TTL_MS` and `RECORDS_CACHE_MAX_ROWS` tune it.
- `schema/perf-indexes.sql`: indexes on (entity, created_at) and (entity, id). Adds indexes only.
- `scripts/load-test.mjs`: 100 simultaneous users on read-only pages; prints p50 / p95 / errors.

Limits (honest)
- The cache is per server process. With more than one copy of the server, a write on one is seen by the others within 2 seconds.
- Code that writes with the database directly (training chunks, access-control pages) does not drop this cache; those entities are read by their own code, and anything else is at most 2 seconds old.
- Database connection pool size lives in the shared db library, which was not part of this change.
