-- Speed for the generic record store. Safe to run more than once; adds indexes only (no data changes). CONCURRENTLY: no table lock while it builds.
-- Every read is "WHERE entity = ? ORDER BY created_at DESC" or "WHERE entity = ? AND id = ?".
CREATE INDEX CONCURRENTLY IF NOT EXISTS operation_records_entity_created_idx ON operation_records (entity, created_at DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS operation_records_entity_id_idx ON operation_records (entity, id);
