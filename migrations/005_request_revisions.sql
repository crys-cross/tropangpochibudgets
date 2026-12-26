-- Version zero is the original immutable bill. Text-only edits can reuse the
-- current allocation set, so existing payment references never need to move.
SET LOCAL lock_timeout = '5s';
CREATE TABLE request_revisions (
  request_id uuid NOT NULL REFERENCES pay_requests(id),
  revision integer NOT NULL CHECK (revision > 0),
  edited_by uuid NOT NULL REFERENCES users(id),
  edited_at timestamptz NOT NULL DEFAULT now(),
  pay_name varchar(120) NOT NULL CHECK (length(btrim(pay_name)) > 0),
  description text NOT NULL CHECK (length(description) <= 2000),
  requester_id uuid NOT NULL REFERENCES users(id),
  due_date date NOT NULL,
  total_amount_minor bigint NOT NULL CHECK (total_amount_minor > 0),
  split_mode text NOT NULL CHECK (split_mode IN ('even','custom')),
  allocation_version integer NOT NULL,
  PRIMARY KEY (request_id, revision)
);
CREATE TRIGGER request_revisions_immutable BEFORE UPDATE OR DELETE ON request_revisions
  FOR EACH ROW EXECUTE FUNCTION forbid_financial_mutation();
ALTER TABLE request_allocations
  ADD COLUMN allocation_version integer NOT NULL DEFAULT 0 CHECK (allocation_version >= 0),
  DROP CONSTRAINT request_allocations_request_user_unique,
  ADD UNIQUE (request_id, allocation_version, user_id);

CREATE VIEW current_requests AS
SELECT r.id, r.created_by, r.created_at, r.currency,
       COALESCE(v.revision, 0) AS revision, COALESCE(v.allocation_version, 0) AS allocation_version,
       COALESCE(v.requester_id, r.requester_id, r.created_by) AS requester_id,
       COALESCE(v.pay_name, r.pay_name) AS pay_name, COALESCE(v.description, r.description) AS description,
       COALESCE(v.due_date, r.due_date) AS due_date, COALESCE(v.split_mode, r.split_mode) AS split_mode,
       COALESCE(v.total_amount_minor, r.total_amount_minor) AS total_amount_minor
FROM pay_requests r LEFT JOIN LATERAL (
  SELECT * FROM request_revisions WHERE request_id = r.id ORDER BY revision DESC LIMIT 1
) v ON true;

CREATE OR REPLACE VIEW allocation_balances AS
SELECT a.id         AS allocation_id,
       a.request_id,
       a.user_id,
       a.allocated_amount_minor,
       COALESCE(p.paid_minor, 0)::bigint                            AS paid_minor,
       (a.allocated_amount_minor - COALESCE(p.paid_minor, 0))::bigint AS remaining_minor,
       p.last_recorded_at
FROM request_allocations a
JOIN current_requests r ON r.id = a.request_id AND r.allocation_version = a.allocation_version
LEFT JOIN (
  SELECT allocation_id,
         SUM(amount_minor)::bigint AS paid_minor,
         MAX(recorded_at)          AS last_recorded_at
  FROM payments
  GROUP BY allocation_id
) p ON p.allocation_id = a.id;

CREATE OR REPLACE VIEW request_balances AS
SELECT r.id AS request_id, r.created_by, r.pay_name, r.description, r.due_date,
       r.total_amount_minor, r.currency, r.split_mode, r.created_at,
       b.paid_minor, r.total_amount_minor - b.paid_minor AS remaining_minor,
       b.participant_count, b.settled_count, b.all_settled,
       CASE WHEN b.all_settled THEN b.last_payment END AS settled_at,
       -- The preceding application version adds its own requester_id to rb.*.
       rc.cancelled_at, rc.cancelled_by, r.revision, r.requester_id AS effective_requester_id, r.allocation_version
FROM current_requests r JOIN (
  SELECT request_id, SUM(paid_minor)::bigint AS paid_minor, COUNT(*)::int AS participant_count,
         COUNT(*) FILTER (WHERE remaining_minor = 0)::int AS settled_count,
         bool_and(remaining_minor = 0) AS all_settled, MAX(last_recorded_at) AS last_payment
  FROM allocation_balances GROUP BY request_id
) b ON b.request_id = r.id
LEFT JOIN request_cancellations rc ON rc.request_id = r.id;

CREATE FUNCTION validate_request_revision() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prev request_balances%ROWTYPE;
BEGIN
  PERFORM id FROM pay_requests WHERE id = NEW.request_id FOR UPDATE;
  SELECT * INTO prev FROM request_balances WHERE request_id = NEW.request_id;
  IF NOT FOUND OR prev.created_by <> NEW.edited_by OR prev.all_settled OR prev.cancelled_at IS NOT NULL
     OR NEW.revision <> prev.revision + 1 THEN
    RAISE EXCEPTION 'invalid request revision' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.allocation_version = prev.allocation_version THEN
    IF (NEW.requester_id, NEW.due_date, NEW.total_amount_minor, NEW.split_mode) <>
       (prev.effective_requester_id, prev.due_date, prev.total_amount_minor, prev.split_mode) THEN
      RAISE EXCEPTION 'only text may change with existing shares' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NEW.allocation_version <> NEW.revision OR prev.paid_minor <> 0 THEN
    RAISE EXCEPTION 'cannot replace these shares' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER valid_revision BEFORE INSERT ON request_revisions
  FOR EACH ROW EXECUTE FUNCTION validate_request_revision();

-- Check each snapshot separately, including the original version zero.
CREATE OR REPLACE FUNCTION check_request_allocations() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rid uuid; ver integer; total bigint; allocated bigint;
BEGIN
  IF TG_TABLE_NAME = 'pay_requests' THEN
    rid := NEW.id; ver := 0;
  ELSE
    rid := NEW.request_id; ver := NEW.allocation_version;
  END IF;
  IF ver = 0 THEN
    SELECT total_amount_minor INTO total FROM pay_requests WHERE id = rid;
  ELSE
    SELECT total_amount_minor INTO total FROM request_revisions
      WHERE request_id = rid AND revision = ver AND allocation_version = ver;
  END IF;
  SELECT SUM(allocated_amount_minor) INTO allocated FROM request_allocations
    WHERE request_id = rid AND allocation_version = ver;
  IF total IS NULL OR allocated IS DISTINCT FROM total THEN
    RAISE EXCEPTION 'allocations must equal request total' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER revision_allocation_sum AFTER INSERT ON request_revisions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_request_allocations();

CREATE FUNCTION require_current_share() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM id FROM pay_requests WHERE id = (SELECT request_id FROM request_allocations WHERE id = NEW.allocation_id) FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM allocation_balances WHERE allocation_id = NEW.allocation_id) THEN
    RAISE EXCEPTION 'obsolete share' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payments_current_share BEFORE INSERT ON payments
  FOR EACH ROW EXECUTE FUNCTION require_current_share();

ALTER TABLE request_revisions ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pochi_app') THEN
    GRANT SELECT, INSERT ON request_revisions TO pochi_app;
    GRANT SELECT ON current_requests TO pochi_app;
    CREATE POLICY pochi_app_access ON request_revisions TO pochi_app USING (true) WITH CHECK (true);
  END IF;
END $$;
