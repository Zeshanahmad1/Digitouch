-- OPTIONAL target relational schema for later phases. NOT required by this release (Phase 1 stores
-- data in the existing operation_records table). Written for PostgreSQL 14+; NOT executed or validated here.
-- Additive only: no existing table is altered or dropped.

CREATE TABLE IF NOT EXISTS noc_alarms (
  id            BIGSERIAL PRIMARY KEY,
  dedupe_key    TEXT        NOT NULL,
  source        TEXT        NOT NULL,
  external_id   TEXT        NOT NULL DEFAULT '',
  severity      TEXT        NOT NULL CHECK (severity IN ('P1','P2','P3','P4')),
  status        TEXT        NOT NULL CHECK (status IN ('firing','resolved')),
  host          TEXT        NOT NULL DEFAULT '',
  summary       TEXT        NOT NULL DEFAULT '',
  labels        JSONB       NOT NULL DEFAULT '{}',
  occurrences   INTEGER     NOT NULL DEFAULT 1,
  started_at    TIMESTAMPTZ NOT NULL,
  last_seen_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at   TIMESTAMPTZ,
  acked_by      BIGINT,
  acked_at      TIMESTAMPTZ,
  channel_id    BIGINT
);
CREATE UNIQUE INDEX IF NOT EXISTS noc_alarms_dedupe_idx ON noc_alarms (dedupe_key);
CREATE INDEX IF NOT EXISTS noc_alarms_status_sev_idx ON noc_alarms (status, severity, started_at DESC);

CREATE TABLE IF NOT EXISTS agent_email_prefs (
  member_id   BIGINT PRIMARY KEY,
  prefs       JSONB       NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS shift_handovers (
  id            BIGSERIAL PRIMARY KEY,
  shift_label   TEXT        NOT NULL,
  draft_text    TEXT        NOT NULL,
  counts        JSONB       NOT NULL DEFAULT '{}',
  created_by    BIGINT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  signed_off_by BIGINT,
  signed_off_at TIMESTAMPTZ,
  emailed_at    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS gis_sites (
  id        BIGSERIAL PRIMARY KEY,
  code      TEXT NOT NULL UNIQUE,
  name      TEXT NOT NULL,
  region    TEXT NOT NULL CHECK (region IN ('north','south','central')),
  latitude  DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  kind      TEXT NOT NULL DEFAULT 'site'
);

CREATE TABLE IF NOT EXISTS maintenance_windows (
  id        BIGSERIAL PRIMARY KEY,
  site_id   BIGINT REFERENCES gis_sites(id),
  title     TEXT NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at   TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at)
);

CREATE TABLE IF NOT EXISTS field_positions (
  id          BIGSERIAL PRIMARY KEY,
  member_id   BIGINT NOT NULL,
  latitude    DOUBLE PRECISION NOT NULL,
  longitude   DOUBLE PRECISION NOT NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS field_positions_member_idx ON field_positions (member_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS cli_audit_log (
  id         BIGSERIAL PRIMARY KEY,
  member_id  BIGINT      NOT NULL,
  vendor     TEXT        NOT NULL,
  device     TEXT        NOT NULL,
  command    TEXT        NOT NULL,
  allowed    BOOLEAN     NOT NULL,
  run_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS glossary_terms (
  id   BIGSERIAL PRIMARY KEY,
  term TEXT NOT NULL UNIQUE,
  note TEXT NOT NULL DEFAULT ''
);
