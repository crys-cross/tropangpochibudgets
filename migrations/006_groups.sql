-- Groups and paying for others (ARCHITECTURE.md §5.10, §9.2). Every request belongs to one
-- group; everything recorded before this migration goes to "Tropang Pochi".
SET LOCAL lock_timeout = '5s';
LOCK TABLE users IN SHARE MODE;
LOCK TABLE pay_requests, payments IN ACCESS EXCLUSIVE MODE;

CREATE TABLE bill_groups (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         varchar(60) NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  created_by   uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  creation_key uuid        NOT NULL DEFAULT gen_random_uuid(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  disabled_at  timestamptz,
  CONSTRAINT bill_groups_creation_key_unique UNIQUE (created_by, creation_key)
);

CREATE TABLE group_members (
  group_id  uuid        NOT NULL REFERENCES bill_groups(id) ON DELETE RESTRICT,
  user_id   uuid        NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  joined_at timestamptz NOT NULL DEFAULT now(),
  left_at   timestamptz,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_members_user_idx ON group_members (user_id, group_id);

CREATE FUNCTION forbid_group_reopen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.disabled_at IS NOT NULL AND NEW.disabled_at IS DISTINCT FROM OLD.disabled_at THEN
    RAISE EXCEPTION 'disabled groups are permanent' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER bill_groups_disabled_once BEFORE UPDATE ON bill_groups
  FOR EACH ROW EXECUTE FUNCTION forbid_group_reopen();

-- pay_requests rejects UPDATE, so a column default fills the existing rows and is then dropped.
-- pochi.local_creator_login is set only by `db:migrate -- --local-creator-login`, local databases only.
DO $$
DECLARE
  gid     uuid := gen_random_uuid();
  creator uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM users) THEN
    SELECT id INTO creator FROM users
     WHERE is_active AND login_name =
           COALESCE(NULLIF(current_setting('pochi.local_creator_login', true), ''), 'kuyang');
    IF creator IS NULL THEN
      RAISE EXCEPTION 'no active account has the login name that should own the Tropang Pochi group (kuyang, or --local-creator-login on a local database)';
    END IF;
    INSERT INTO bill_groups (id, name, created_by) VALUES (gid, 'Tropang Pochi', creator);
    INSERT INTO group_members (group_id, user_id) SELECT gid, id FROM users;
  END IF;
  EXECUTE format('ALTER TABLE pay_requests ADD COLUMN group_id uuid NOT NULL DEFAULT %L::uuid', gid);
END
$$;
ALTER TABLE pay_requests
  ALTER COLUMN group_id DROP DEFAULT,
  ADD CONSTRAINT pay_requests_group_fk FOREIGN KEY (group_id) REFERENCES bill_groups(id) ON DELETE RESTRICT;
CREATE INDEX pay_requests_group_idx ON pay_requests (group_id, created_at);

-- NULL on rows from before this migration means the payer recorded it. NOT VALID leaves those
-- rows alone but still requires a recorder on every new one.
ALTER TABLE payments
  ADD COLUMN recorded_by uuid REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT payments_recorder_required CHECK (recorded_by IS NOT NULL) NOT VALID;

-- Defense in depth: only a current member of an active group can record a payment in it.
CREATE FUNCTION require_group_recorder() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM request_allocations a
      JOIN pay_requests r  ON r.id = a.request_id
      JOIN bill_groups g   ON g.id = r.group_id AND g.disabled_at IS NULL
      JOIN group_members m ON m.group_id = g.id AND m.user_id = NEW.recorded_by AND m.left_at IS NULL
     WHERE a.id = NEW.allocation_id
  ) THEN
    RAISE EXCEPTION 'recorder is not a current member of this group' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER payments_group_recorder BEFORE INSERT ON payments
  FOR EACH ROW EXECUTE FUNCTION require_group_recorder();

ALTER TABLE bill_groups   ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pochi_app') THEN
    GRANT SELECT, INSERT ON bill_groups, group_members TO pochi_app;
    GRANT UPDATE (disabled_at) ON bill_groups TO pochi_app;
    GRANT UPDATE (joined_at, left_at) ON group_members TO pochi_app;
    CREATE POLICY pochi_app_access ON bill_groups TO pochi_app USING (true) WITH CHECK (true);
    CREATE POLICY pochi_app_access ON group_members TO pochi_app USING (true) WITH CHECK (true);
  END IF;
END
$$;
