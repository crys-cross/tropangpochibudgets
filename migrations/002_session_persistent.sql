-- "Keep me signed in": a persistent session gets a longer lifetime and a persistent cookie.
-- Existing sessions keep the original browser-session policy.
ALTER TABLE sessions ADD COLUMN persistent boolean NOT NULL DEFAULT false;
