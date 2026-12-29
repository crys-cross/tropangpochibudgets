-- Production hardening (ARCHITECTURE.md §5.6 / §10): run as the database owner after
-- migrations. The app connects as `pochi_app`, which can read everything it needs and
-- append financial records, but can never update or delete them. Migrations and owner
-- scripts (provision / reset / deactivate) use a separate privileged role.

CREATE ROLE pochi_app LOGIN PASSWORD :'app_password';

GRANT USAGE ON SCHEMA public TO pochi_app;

-- Accounts: read; owner scripts change them, the app only reads.
GRANT SELECT ON users TO pochi_app;
-- Password change from the app updates the caller's own row.
GRANT UPDATE (password_hash, must_change_password, updated_at) ON users TO pochi_app;

-- Sessions and rate limits are operational, not financial.
GRANT SELECT, INSERT, UPDATE, DELETE ON sessions, rate_limit_buckets TO pochi_app;

-- Financial ledger: append-only.
GRANT SELECT, INSERT ON pay_requests, request_allocations, request_revisions, payments TO pochi_app;
-- SELECT ... FOR UPDATE row locks (payment serialization) need UPDATE privilege on some
-- column; the immutability triggers still reject every actual UPDATE or DELETE.
GRANT UPDATE (id) ON pay_requests, request_allocations TO pochi_app;
GRANT SELECT ON current_requests, allocation_balances, request_balances TO pochi_app;
GRANT EXECUTE ON FUNCTION pay_status(boolean, date, date) TO pochi_app;
-- Cancellations (migration 003) are append-only events, like the rest of the ledger.
GRANT SELECT, INSERT ON request_cancellations TO pochi_app;
GRANT EXECUTE ON FUNCTION pay_status(boolean, date, date, boolean) TO pochi_app;

-- Groups (migration 006). UPDATE on disabled_at also allows the row lock every write takes first.
GRANT SELECT, INSERT ON bill_groups, group_members TO pochi_app;
GRANT UPDATE (disabled_at) ON bill_groups TO pochi_app;
GRANT UPDATE (joined_at, left_at) ON group_members TO pochi_app;

-- Supabase with "Enable RLS on new tables automatically": every table has row-level security
-- on and no policies, which would block pochi_app (it does not own the tables). Let pochi_app
-- through; the GRANTs above still limit what it can do, and anon/authenticated stay blocked.
-- `npm run db:setup-remote` applies this (and the rest of this file) automatically.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'sessions', 'rate_limit_buckets', 'pay_requests',
                           'request_allocations', 'request_revisions', 'payments', 'request_cancellations',
                           'bill_groups', 'group_members'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS pochi_app_access ON %I', t);
    EXECUTE format('CREATE POLICY pochi_app_access ON %I TO pochi_app USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
