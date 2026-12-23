-- NULL preserves self-requests, including writes from pre-upgrade clients.
SET LOCAL lock_timeout = '5s';
ALTER TABLE pay_requests ADD COLUMN requester_id uuid REFERENCES users(id) ON DELETE RESTRICT;
