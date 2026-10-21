-- PROPOSED schema for the parts of the platform spec that do not exist yet.
-- NOT applied and NOT used by the running app (which stores data in `operation_records`).
-- Review before use; it assumes a `team_members(id)` table in a future relational layer.

CREATE TABLE gis_sites (
  id            BIGSERIAL PRIMARY KEY,
  site_code     TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  region        TEXT NOT NULL CHECK (region IN ('north','south','central')),
  latitude      DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude     DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  kind          TEXT NOT NULL DEFAULT 'site',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE maintenance_windows (
  id            BIGSERIAL PRIMARY KEY,
  site_id       BIGINT REFERENCES gis_sites(id) ON DELETE SET NULL,
  title         TEXT NOT NULL,
  starts_at     TIMESTAMPTZ NOT NULL,
  ends_at       TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
  created_by    BIGINT NOT NULL
);

CREATE TABLE field_vehicles (
  id            BIGSERIAL PRIMARY KEY,
  label         TEXT NOT NULL,
  driver_id     BIGINT,
  last_lat      DOUBLE PRECISION,
  last_lng      DOUBLE PRECISION,
  last_seen_at  TIMESTAMPTZ
);

CREATE TABLE message_receipts (
  message_id    BIGINT NOT NULL,
  member_id     BIGINT NOT NULL,
  delivered_at  TIMESTAMPTZ,
  read_at       TIMESTAMPTZ,
  PRIMARY KEY (message_id, member_id)
);

CREATE TABLE handover_signoffs (
  id            BIGSERIAL PRIMARY KEY,
  shift_date    DATE NOT NULL,
  shift_name    TEXT NOT NULL,
  lead_id       BIGINT NOT NULL,
  body          TEXT NOT NULL,
  signed_at     TIMESTAMPTZ,
  emailed_to    TEXT[]
);
CREATE INDEX ON message_receipts (member_id, read_at);
CREATE INDEX ON maintenance_windows (starts_at, ends_at);
