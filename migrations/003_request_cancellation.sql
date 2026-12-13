-- Request cancellation as an append-only event (ARCHITECTURE.md §5.8). Cancelling never
-- edits or deletes the request or its payments: it adds one immutable row. Payments
-- recorded before the cancellation stay in the ledger and in the request's history.

CREATE TABLE request_cancellations (
  request_id   uuid        PRIMARY KEY REFERENCES pay_requests(id) ON DELETE RESTRICT,
  cancelled_by uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  cancelled_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER request_cancellations_immutable BEFORE UPDATE OR DELETE ON request_cancellations
  FOR EACH ROW EXECUTE FUNCTION forbid_financial_mutation();

-- Defense in depth for any writer that bypasses the service layer: only the request's
-- creator may cancel it, and a fully settled request can't be cancelled.
CREATE FUNCTION check_request_cancellation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  creator uuid;
  settled boolean;
BEGIN
  SELECT created_by INTO creator FROM pay_requests WHERE id = NEW.request_id;
  IF creator IS DISTINCT FROM NEW.cancelled_by THEN
    RAISE EXCEPTION 'only the creator can cancel request %', NEW.request_id USING ERRCODE = 'check_violation';
  END IF;
  SELECT bool_and(remaining_minor = 0) INTO settled FROM allocation_balances WHERE request_id = NEW.request_id;
  IF settled THEN
    RAISE EXCEPTION 'request % is fully paid and cannot be cancelled', NEW.request_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER request_cancellations_valid BEFORE INSERT ON request_cancellations
  FOR EACH ROW EXECUTE FUNCTION check_request_cancellation();

-- No payment may be recorded against a cancelled request.
CREATE FUNCTION forbid_payment_on_cancelled() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM request_allocations a JOIN request_cancellations c ON c.request_id = a.request_id
     WHERE a.id = NEW.allocation_id
  ) THEN
    RAISE EXCEPTION 'request for allocation % is cancelled', NEW.allocation_id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER payments_not_cancelled BEFORE INSERT ON payments
  FOR EACH ROW EXECUTE FUNCTION forbid_payment_on_cancelled();

-- Expose the cancellation on the derived balances view (new columns go last).
CREATE OR REPLACE VIEW request_balances AS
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
       CASE WHEN bool_and(ab.remaining_minor = 0) THEN MAX(ab.last_recorded_at) END AS settled_at,
       rc.cancelled_at,
       rc.cancelled_by
FROM pay_requests r
JOIN allocation_balances ab ON ab.request_id = r.id
LEFT JOIN request_cancellations rc ON rc.request_id = r.id
GROUP BY r.id, rc.request_id;

-- Status rule with cancellation. Cancelled wins: a cancelled request is never settled
-- (enforced above) and accepts no further payments.
CREATE FUNCTION pay_status(all_settled boolean, due date, business_today date, cancelled boolean)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
           WHEN cancelled THEN 'cancelled'
           WHEN all_settled THEN 'paid'
           WHEN due < business_today THEN 'overdue'
           ELSE 'active'
         END
$$;

CREATE INDEX request_cancellations_at_idx ON request_cancellations (cancelled_at, request_id);

-- Production runtime role (ops/runtime-role.sql): append-only access to the new table.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pochi_app') THEN
    GRANT SELECT, INSERT ON request_cancellations TO pochi_app;
    GRANT SELECT ON request_balances TO pochi_app;
    GRANT EXECUTE ON FUNCTION pay_status(boolean, date, date, boolean) TO pochi_app;
  END IF;
END
$$;
