-- DESIGN ONLY (not wired). Use when traffic grows beyond what one-JSON-record-per-day handles comfortably.
-- Move MoneyService.loadBuckets / saveBuckets to these tables; nothing else reads the day records directly.
CREATE TABLE IF NOT EXISTS traffic_hourly (
  hour         timestamptz NOT NULL,
  client_id    text        NOT NULL,
  vendor_id    text        NOT NULL,
  mcc_mnc      text        NOT NULL,
  submitted    integer     NOT NULL DEFAULT 0,
  delivered    integer     NOT NULL DEFAULT 0,
  failed       integer     NOT NULL DEFAULT 0,
  rejected     integer     NOT NULL DEFAULT 0,
  expired      integer     NOT NULL DEFAULT 0,
  pending      integer     NOT NULL DEFAULT 0,
  latency_sum_ms bigint    NOT NULL DEFAULT 0,
  latency_n    integer     NOT NULL DEFAULT 0,
  fast_dlr     integer     NOT NULL DEFAULT 0,
  dest_count   integer     NOT NULL DEFAULT 0,
  unique_dest  integer     NOT NULL DEFAULT 0,
  seq_pairs    integer     NOT NULL DEFAULT 0,
  top_prefix   text        NOT NULL DEFAULT '',
  top_prefix_parts integer NOT NULL DEFAULT 0,
  PRIMARY KEY (hour, client_id, vendor_id, mcc_mnc)
);
CREATE INDEX IF NOT EXISTS traffic_hourly_client ON traffic_hourly (client_id, hour);
CREATE INDEX IF NOT EXISTS traffic_hourly_vendor ON traffic_hourly (vendor_id, hour);

CREATE TABLE IF NOT EXISTS traffic_trace (   -- purge rows older than the keep period (default 14 days)
  ref text NOT NULL, dest_hash text NOT NULL, ts timestamptz NOT NULL, client_id text NOT NULL, vendor_id text NOT NULL,
  mcc_mnc text NOT NULL, status text NOT NULL, err text NOT NULL DEFAULT '', latency_ms integer, sender text NOT NULL DEFAULT '',
  PRIMARY KEY (ref, vendor_id)
);
CREATE INDEX IF NOT EXISTS traffic_trace_dest ON traffic_trace (dest_hash, ts);
CREATE INDEX IF NOT EXISTS traffic_trace_ts ON traffic_trace (ts);

CREATE TABLE IF NOT EXISTS traffic_invoice_seq (year int PRIMARY KEY, last int NOT NULL);  -- SELECT ... FOR UPDATE when issuing from several servers
CREATE TABLE IF NOT EXISTS traffic_audit (seq bigint PRIMARY KEY, at timestamptz NOT NULL, by text NOT NULL, action text NOT NULL, detail jsonb NOT NULL, prev char(64) NOT NULL, hash char(64) NOT NULL);
