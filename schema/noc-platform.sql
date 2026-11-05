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


-- =====================================================================================================
-- WHOLESALE SMS CARRIER BILLING / LEAST-COST ROUTING (LCR) LAYER
-- Additive and idempotent: safe to re-run. Runs as one transaction (all-or-nothing).
-- Column names below are mirrored 1:1 by the TypeScript interfaces in
-- artifacts/mockup-sandbox/src/components/work-tools.tsx (snake_case on purpose).
-- Tier margins applied on top of the cheapest ACTIVE vendor route:  Silver +20%, Gold +12%, Platinum +5%.
-- =====================================================================================================
BEGIN;

-- ---------- 1. Unified profiles (Customers, Vendors, Clients) ----------
CREATE TABLE IF NOT EXISTS customer_vendor_profiles (
  id                  BIGSERIAL     PRIMARY KEY,
  carrier_id          TEXT          NOT NULL UNIQUE CHECK (carrier_id ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,47}$'),
  company_name        TEXT          NOT NULL CHECK (length(btrim(company_name)) > 0),
  entity_type         TEXT          NOT NULL CHECK (entity_type IN ('CUSTOMER','VENDOR','CLIENT')),
  region              TEXT          NOT NULL CHECK (region IN ('UK','UAE','Asia','Global')),
  protocol_preference TEXT          NOT NULL CHECK (protocol_preference IN ('SMPP','HTTP_API','IP_BIND','SSL_TLS')),
  wallet_balance      NUMERIC(18,6) NOT NULL DEFAULT 0,
  traffic_tier        TEXT          NOT NULL DEFAULT 'Silver' CHECK (traffic_tier IN ('Silver','Gold','Platinum')),
  status              TEXT          NOT NULL DEFAULT 'Staging' CHECK (status IN ('Active','Suspended','Staging')),
  created_at          TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_vendor_profiles_type_idx ON customer_vendor_profiles (entity_type, status);

-- ---------- 2. Upstream supplier cost per network (mcc_mnc) ----------
CREATE TABLE IF NOT EXISTS vendor_rates (
  id          BIGSERIAL     PRIMARY KEY,
  vendor_id   TEXT          NOT NULL REFERENCES customer_vendor_profiles (carrier_id) ON UPDATE CASCADE ON DELETE CASCADE,
  mcc_mnc     TEXT          NOT NULL CHECK (mcc_mnc ~ '^[0-9]{3}-[0-9]{2,3}$'),
  route_cost  NUMERIC(12,6) NOT NULL CHECK (route_cost >= 0),
  ingest_type TEXT          NOT NULL DEFAULT 'AUTOMATED_INGEST' CHECK (ingest_type IN ('AUTOMATED_INGEST','MANUAL_OVERRIDE')),
  updated_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT vendor_rates_vendor_mcc_uq UNIQUE (vendor_id, mcc_mnc)
);
CREATE INDEX IF NOT EXISTS vendor_rates_mcc_idx ON vendor_rates (mcc_mnc, route_cost);

-- ---------- 3. Client-facing price matrix ----------
CREATE TABLE IF NOT EXISTS client_rates (
  id                   BIGSERIAL     PRIMARY KEY,
  client_id            TEXT          NOT NULL REFERENCES customer_vendor_profiles (carrier_id) ON UPDATE CASCADE ON DELETE CASCADE,
  mcc_mnc              TEXT          NOT NULL CHECK (mcc_mnc ~ '^[0-9]{3}-[0-9]{2,3}$'),
  custom_rate          NUMERIC(12,6) NOT NULL CHECK (custom_rate >= 0),
  target_margin_pct    NUMERIC(7,2)  NOT NULL DEFAULT 20,
  manual_override_lock BOOLEAN       NOT NULL DEFAULT FALSE,
  approval_status      TEXT          NOT NULL DEFAULT 'Staging' CHECK (approval_status IN ('Staging','Deployed')),
  updated_at           TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS client_rates_client_mcc_uq ON client_rates (client_id, mcc_mnc);
CREATE INDEX IF NOT EXISTS client_rates_mcc_idx ON client_rates (mcc_mnc);
CREATE INDEX IF NOT EXISTS client_rates_staging_idx ON client_rates (approval_status) WHERE approval_status = 'Staging';

-- ---------- 4. Pure helpers (single source of truth for the margin rules) ----------
CREATE OR REPLACE FUNCTION fn_lcr_tier_margin_pct(p_tier TEXT)
RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_tier WHEN 'Silver' THEN 20::numeric WHEN 'Gold' THEN 12::numeric WHEN 'Platinum' THEN 5::numeric ELSE 20::numeric END;
$$;

-- Cheapest cost among ACTIVE vendors for one network; NULL when no active vendor serves it.
CREATE OR REPLACE FUNCTION fn_lcr_best_cost(p_mcc_mnc TEXT)
RETURNS NUMERIC LANGUAGE sql STABLE AS $$
  SELECT MIN(vr.route_cost)
    FROM vendor_rates vr
    JOIN customer_vendor_profiles p ON p.carrier_id = vr.vendor_id
   WHERE vr.mcc_mnc = p_mcc_mnc AND p.entity_type = 'VENDOR' AND p.status = 'Active';
$$;

-- ---------- 5. Guards ----------
CREATE OR REPLACE FUNCTION fn_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_profiles_touch ON customer_vendor_profiles;
CREATE TRIGGER trg_profiles_touch BEFORE UPDATE ON customer_vendor_profiles
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();

-- vendor_rates may only point at VENDOR profiles; client_rates only at CLIENT / CUSTOMER profiles.
CREATE OR REPLACE FUNCTION fn_guard_rate_owner()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_type TEXT;
BEGIN
  IF TG_TABLE_NAME = 'vendor_rates' THEN
    SELECT entity_type INTO v_type FROM customer_vendor_profiles WHERE carrier_id = NEW.vendor_id;
    IF v_type IS DISTINCT FROM 'VENDOR' THEN
      RAISE EXCEPTION 'vendor_rates.vendor_id % must reference a VENDOR profile (found %)', NEW.vendor_id, COALESCE(v_type, 'none');
    END IF;
  ELSE
    SELECT entity_type INTO v_type FROM customer_vendor_profiles WHERE carrier_id = NEW.client_id;
    IF v_type IS NULL OR v_type NOT IN ('CLIENT','CUSTOMER') THEN
      RAISE EXCEPTION 'client_rates.client_id % must reference a CLIENT or CUSTOMER profile (found %)', NEW.client_id, COALESCE(v_type, 'none');
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_vendor_rates_guard ON vendor_rates;
CREATE TRIGGER trg_vendor_rates_guard BEFORE INSERT OR UPDATE ON vendor_rates
  FOR EACH ROW EXECUTE FUNCTION fn_guard_rate_owner();

DROP TRIGGER IF EXISTS trg_client_rates_guard ON client_rates;
CREATE TRIGGER trg_client_rates_guard BEFORE INSERT OR UPDATE OF client_id ON client_rates
  FOR EACH ROW EXECUTE FUNCTION fn_guard_rate_owner();

-- A profile that already owns rates cannot switch to an entity type that would orphan them.
CREATE OR REPLACE FUNCTION fn_guard_entity_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.entity_type IS DISTINCT FROM OLD.entity_type THEN
    IF NEW.entity_type <> 'VENDOR' AND EXISTS (SELECT 1 FROM vendor_rates WHERE vendor_id = OLD.carrier_id) THEN
      RAISE EXCEPTION '% still owns vendor_rates; delete them before changing entity_type', OLD.carrier_id;
    END IF;
    IF NEW.entity_type = 'VENDOR' AND EXISTS (SELECT 1 FROM client_rates WHERE client_id = OLD.carrier_id) THEN
      RAISE EXCEPTION '% still owns client_rates; delete them before changing entity_type', OLD.carrier_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_profiles_entity_guard ON customer_vendor_profiles;
CREATE TRIGGER trg_profiles_entity_guard BEFORE UPDATE OF entity_type ON customer_vendor_profiles
  FOR EACH ROW EXECUTE FUNCTION fn_guard_entity_change();

-- ---------- 6. Row-level rules on client_rates (lock semantics + safe-release workflow) ----------
--   * lock turned OFF  -> admin override is wiped; rate is recalculated from cheapest active vendor + tier margin.
--   * lock ON          -> target_margin_pct is kept in sync with the admin's custom_rate.
--   * any custom_rate change -> approval_status falls back to 'Staging' (must be re-approved before it goes live).
CREATE OR REPLACE FUNCTION fn_client_rate_sync()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_best NUMERIC;
  v_tier TEXT;
  v_pct  NUMERIC;
BEGIN
  v_best := fn_lcr_best_cost(NEW.mcc_mnc);

  IF NEW.manual_override_lock THEN
    IF v_best IS NOT NULL AND v_best > 0 THEN
      NEW.target_margin_pct := ROUND((NEW.custom_rate - v_best) / v_best * 100, 2);
    END IF;
  ELSIF TG_OP = 'UPDATE' AND OLD.manual_override_lock THEN
    SELECT traffic_tier INTO v_tier FROM customer_vendor_profiles WHERE carrier_id = NEW.client_id;
    IF v_best IS NOT NULL THEN
      v_pct := fn_lcr_tier_margin_pct(v_tier);
      NEW.custom_rate := ROUND(v_best * (1 + v_pct / 100), 6);
      NEW.target_margin_pct := v_pct;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.custom_rate IS DISTINCT FROM OLD.custom_rate THEN
    NEW.approval_status := 'Staging';
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_client_rates_sync ON client_rates;
CREATE TRIGGER trg_client_rates_sync BEFORE INSERT OR UPDATE ON client_rates
  FOR EACH ROW EXECUTE FUNCTION fn_client_rate_sync();

-- ---------- 7. LCR + margin propagation daemon ----------
CREATE OR REPLACE FUNCTION fn_process_lcr_margin()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_codes    TEXT[];
  v_code     TEXT;
  v_best     NUMERIC;
  v_route    RECORD;
  v_pct      NUMERIC;
  v_new_rate NUMERIC(12,6);
BEGIN
  v_codes := ARRAY[NEW.mcc_mnc];
  IF TG_OP = 'UPDATE' AND OLD.mcc_mnc IS DISTINCT FROM NEW.mcc_mnc THEN
    v_codes := v_codes || OLD.mcc_mnc;
  END IF;

  FOREACH v_code IN ARRAY v_codes LOOP
    v_best := fn_lcr_best_cost(v_code);
    IF v_best IS NULL THEN
      CONTINUE; -- no active vendor serves this network: leave client prices untouched
    END IF;

    FOR v_route IN
      SELECT cr.id, cr.custom_rate, cr.target_margin_pct, cr.manual_override_lock, p.traffic_tier
        FROM client_rates cr
        JOIN customer_vendor_profiles p ON p.carrier_id = cr.client_id
       WHERE cr.mcc_mnc = v_code
       ORDER BY cr.id
         FOR UPDATE OF cr
    LOOP
      IF v_route.manual_override_lock THEN
        CONTINUE; -- admin override is protected: never auto-updated
      END IF;

      v_pct      := fn_lcr_tier_margin_pct(v_route.traffic_tier);
      v_new_rate := ROUND(v_best * (1 + v_pct / 100), 6);

      IF v_new_rate IS DISTINCT FROM v_route.custom_rate OR v_pct IS DISTINCT FROM v_route.target_margin_pct THEN
        UPDATE client_rates
           SET custom_rate = v_new_rate, target_margin_pct = v_pct
         WHERE id = v_route.id; -- fn_client_rate_sync pushes the row back to 'Staging' when the price moved
      END IF;
    END LOOP;
  END LOOP;

  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_vendor_rates_lcr ON vendor_rates;
CREATE TRIGGER trg_vendor_rates_lcr AFTER INSERT OR UPDATE ON vendor_rates
  FOR EACH ROW EXECUTE FUNCTION fn_process_lcr_margin();

-- ---------- 8. Profile changes that must re-price routes ----------
--   * vendor status flips (Active/Suspended/Staging) change who is "cheapest active" -> re-fire the LCR daemon.
--   * client tier changes -> re-price that client's UNLOCKED routes at the new tier margin.
CREATE OR REPLACE FUNCTION fn_process_profile_change()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_route    RECORD;
  v_best     NUMERIC;
  v_pct      NUMERIC;
  v_new_rate NUMERIC(12,6);
BEGIN
  IF NEW.entity_type = 'VENDOR' AND NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE vendor_rates SET updated_at = now() WHERE vendor_id = NEW.carrier_id;
  END IF;

  IF NEW.entity_type IN ('CLIENT','CUSTOMER') AND NEW.traffic_tier IS DISTINCT FROM OLD.traffic_tier THEN
    v_pct := fn_lcr_tier_margin_pct(NEW.traffic_tier);
    FOR v_route IN
      SELECT id, mcc_mnc, custom_rate FROM client_rates
       WHERE client_id = NEW.carrier_id AND NOT manual_override_lock ORDER BY id FOR UPDATE
    LOOP
      v_best := fn_lcr_best_cost(v_route.mcc_mnc);
      IF v_best IS NULL THEN
        CONTINUE;
      END IF;
      v_new_rate := ROUND(v_best * (1 + v_pct / 100), 6);
      UPDATE client_rates SET custom_rate = v_new_rate, target_margin_pct = v_pct WHERE id = v_route.id;
    END LOOP;
  END IF;

  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_profiles_reprice ON customer_vendor_profiles;
CREATE TRIGGER trg_profiles_reprice AFTER UPDATE OF status, traffic_tier ON customer_vendor_profiles
  FOR EACH ROW EXECUTE FUNCTION fn_process_profile_change();

-- No seed data on purpose: the app starts empty and everything comes from real uploads and entries.

COMMIT;
