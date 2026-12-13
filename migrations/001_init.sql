-- Initial schema for Tropang Pochi Budgets (see ARCHITECTURE.md §5).
-- Financial records are append-only: balances and statuses are derived, never stored.

CREATE TABLE users (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  login_name           varchar(64)  NOT NULL UNIQUE CHECK (login_name ~ '^[a-z0-9._-]{3,64}$'),
  display_name         varchar(100) NOT NULL CHECK (char_length(btrim(display_name)) > 0),
  password_hash        text         NOT NULL,
  must_change_password boolean      NOT NULL DEFAULT true,
  is_active            boolean      NOT NULL DEFAULT true,
  created_at           timestamptz  NOT NULL DEFAULT now(),
  updated_at           timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  token_hash      bytea       NOT NULL UNIQUE,
  csrf_token_hash bytea       NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL
);
CREATE INDEX sessions_user_id_idx    ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

CREATE TABLE pay_requests (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by            uuid         NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  pay_name              varchar(120) NOT NULL CHECK (char_length(btrim(pay_name)) BETWEEN 1 AND 120),
  description           text         NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  due_date              date         NOT NULL,
  total_amount_minor    bigint       NOT NULL CHECK (total_amount_minor > 0),
  currency              char(3)      NOT NULL,
  split_mode            text         NOT NULL CHECK (split_mode IN ('even', 'custom')),
  creation_key          uuid         NOT NULL,
  creation_payload_hash bytea        NOT NULL,
  created_at            timestamptz  NOT NULL DEFAULT now(),
  CONSTRAINT pay_requests_creation_key_unique UNIQUE (created_by, creation_key)
);
CREATE INDEX pay_requests_due_idx        ON pay_requests (due_date, id);
CREATE INDEX pay_requests_created_by_idx ON pay_requests (created_by);

CREATE TABLE request_allocations (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id             uuid        NOT NULL REFERENCES pay_requests(id) ON DELETE RESTRICT,
  user_id                uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  allocated_amount_minor bigint      NOT NULL CHECK (allocated_amount_minor > 0),
  created_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT request_allocations_request_user_unique UNIQUE (request_id, user_id),
  CONSTRAINT request_allocations_id_user_unique      UNIQUE (id, user_id)
);
CREATE INDEX request_allocations_user_idx ON request_allocations (user_id, request_id);

CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_id   uuid        NOT NULL,
  payer_user_id   uuid        NOT NULL,
  amount_minor    bigint      NOT NULL CHECK (amount_minor > 0),
  idempotency_key uuid        NOT NULL,
  payload_hash    bytea       NOT NULL,
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  -- The payer must own the allocation: enforced by the database, not only the service.
  CONSTRAINT payments_owner_fk FOREIGN KEY (allocation_id, payer_user_id)
    REFERENCES request_allocations (id, user_id) ON DELETE RESTRICT,
  CONSTRAINT payments_idempotency_unique UNIQUE (payer_user_id, idempotency_key)
);
CREATE INDEX payments_allocation_idx ON payments (allocation_id, recorded_at, id);

-- Shared fixed-window rate limiter usable by every application instance.
CREATE TABLE rate_limit_buckets (
  bucket_key   text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  hits         integer     NOT NULL
);

-- ---------------------------------------------------------------------------
-- Derived balances. Payments are aggregated per allocation BEFORE joining to
-- requests so one-to-many joins can never double-count money.
-- ---------------------------------------------------------------------------
CREATE VIEW allocation_balances AS
SELECT a.id         AS allocation_id,
       a.request_id,
       a.user_id,
       a.allocated_amount_minor,
       COALESCE(p.paid_minor, 0)::bigint                            AS paid_minor,
       (a.allocated_amount_minor - COALESCE(p.paid_minor, 0))::bigint AS remaining_minor,
       p.last_recorded_at
FROM request_allocations a
LEFT JOIN (
  SELECT allocation_id,
         SUM(amount_minor)::bigint AS paid_minor,
         MAX(recorded_at)          AS last_recorded_at
  FROM payments
  GROUP BY allocation_id
) p ON p.allocation_id = a.id;

CREATE VIEW request_balances AS
SELECT r.id AS request_id,
       r.created_by,
       r.pay_name,
       r.description,
       r.due_date,
       r.total_amount_minor,
       r.currency,
       r.split_mode,
       r.created_at,
       SUM(ab.paid_minor)::bigint                              AS paid_minor,
       (r.total_amount_minor - SUM(ab.paid_minor))::bigint     AS remaining_minor,
       COUNT(*)::int                                           AS participant_count,
       (COUNT(*) FILTER (WHERE ab.remaining_minor = 0))::int   AS settled_count,
       bool_and(ab.remaining_minor = 0)                        AS all_settled,
       CASE WHEN bool_and(ab.remaining_minor = 0) THEN MAX(ab.last_recorded_at) END AS settled_at
FROM pay_requests r
JOIN allocation_balances ab ON ab.request_id = r.id
GROUP BY r.id;

-- The single authoritative status rule (ARCHITECTURE.md §7.2). Paid wins over the deadline;
-- the due date is inclusive, so a request due today is still Active.
CREATE FUNCTION pay_status(all_settled boolean, due date, business_today date)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
           WHEN all_settled THEN 'paid'
           WHEN due < business_today THEN 'overdue'
           ELSE 'active'
         END
$$;

-- ---------------------------------------------------------------------------
-- Defense in depth: financial rows are immutable to normal operations.
-- ---------------------------------------------------------------------------
CREATE FUNCTION forbid_financial_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'financial records are immutable (% on %)', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END
$$;

CREATE TRIGGER pay_requests_immutable BEFORE UPDATE OR DELETE ON pay_requests
  FOR EACH ROW EXECUTE FUNCTION forbid_financial_mutation();
CREATE TRIGGER request_allocations_immutable BEFORE UPDATE OR DELETE ON request_allocations
  FOR EACH ROW EXECUTE FUNCTION forbid_financial_mutation();
CREATE TRIGGER payments_immutable BEFORE UPDATE OR DELETE ON payments
  FOR EACH ROW EXECUTE FUNCTION forbid_financial_mutation();

-- Cross-row invariants checked at commit, protecting against any future writer that
-- bypasses the service layer (ARCHITECTURE.md §5.6).
CREATE FUNCTION check_request_allocations() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rid uuid;
  total bigint;
  allocated bigint;
BEGIN
  -- Separate branches: PL/pgSQL resolves NEW.<field> only in the branch that runs.
  IF TG_TABLE_NAME = 'pay_requests' THEN
    rid := NEW.id;
  ELSE
    rid := NEW.request_id;
  END IF;
  SELECT total_amount_minor INTO total FROM pay_requests WHERE id = rid;
  SELECT COALESCE(SUM(allocated_amount_minor), 0) INTO allocated
    FROM request_allocations WHERE request_id = rid;
  IF allocated <> total THEN
    RAISE EXCEPTION 'allocations (%) must equal request total (%) for request %', allocated, total, rid
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER pay_requests_allocation_sum
  AFTER INSERT ON pay_requests DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_request_allocations();
CREATE CONSTRAINT TRIGGER request_allocations_allocation_sum
  AFTER INSERT ON request_allocations DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_request_allocations();

CREATE FUNCTION check_payment_within_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  allocated bigint;
  paid bigint;
BEGIN
  SELECT allocated_amount_minor INTO allocated FROM request_allocations WHERE id = NEW.allocation_id;
  SELECT COALESCE(SUM(amount_minor), 0) INTO paid FROM payments WHERE allocation_id = NEW.allocation_id;
  IF paid > allocated THEN
    RAISE EXCEPTION 'payments (%) exceed allocation (%) for %', paid, allocated, NEW.allocation_id
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER payments_within_allocation
  AFTER INSERT ON payments DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_payment_within_allocation();
