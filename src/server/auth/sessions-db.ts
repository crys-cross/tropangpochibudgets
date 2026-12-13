import "server-only";
import { query, type Db } from "../db";
import { newToken, sha256 } from "./tokens";

const DAY_MS = 24 * 60 * 60 * 1000;
// Default session: browser-session cookie, 7-day absolute and 24-hour idle expiry.
export const SESSION_ABSOLUTE_MS = 7 * DAY_MS;
export const SESSION_IDLE_MS = DAY_MS;
// "Keep me signed in": persistent cookie, 30-day absolute and 14-day idle expiry.
export const PERSISTENT_ABSOLUTE_MS = 30 * DAY_MS;
export const PERSISTENT_IDLE_MS = 14 * DAY_MS;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000; // throttle last_seen_at writes

export type IssuedSession = { token: string; csrfToken: string; expiresAt: Date; persistent: boolean };

/** Inserts a session storing only hashes; the raw token goes to the cookie, never the DB. */
export async function createSession(db: Db, userId: string, opts: { persistent?: boolean } = {}): Promise<IssuedSession> {
  const persistent = opts.persistent === true;
  const token = newToken();
  const csrfToken = newToken();
  const { rows } = await query<{ expires_at: Date }>(
    `INSERT INTO sessions (user_id, token_hash, csrf_token_hash, expires_at, persistent)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4), $5)
     RETURNING expires_at`,
    [userId, sha256(token), sha256(csrfToken), (persistent ? PERSISTENT_ABSOLUTE_MS : SESSION_ABSOLUTE_MS) / 1000, persistent],
    db,
  );
  return { token, csrfToken, expiresAt: rows[0]!.expires_at, persistent };
}

/** Idle cutoff that follows each row's own policy; both arguments are SQL placeholders in seconds. */
const idleCutoff = (idle: string, persistentIdle: string) =>
  `now() - make_interval(secs => CASE WHEN s.persistent THEN ${persistentIdle}::float8 ELSE ${idle}::float8 END)`;

export type SessionRow = {
  session_id: string;
  csrf_token_hash: Buffer;
  last_seen_at: Date;
  persistent: boolean;
  user_id: string;
  display_name: string;
  must_change_password: boolean;
};

/** Looks up a live session: absolute and idle expiry plus account status are checked here,
 *  so expired sessions fail even before any cleanup job runs. */
export async function findLiveSession(token: string): Promise<SessionRow | null> {
  const { rows } = await query<SessionRow>(
    `SELECT s.id AS session_id, s.csrf_token_hash, s.last_seen_at, s.persistent,
            u.id AS user_id, u.display_name, u.must_change_password
       FROM sessions s
       JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.expires_at > now()
        AND s.last_seen_at > ${idleCutoff("$2", "$3")}
        AND u.is_active`,
    [sha256(token), SESSION_IDLE_MS / 1000, PERSISTENT_IDLE_MS / 1000],
  );
  const row = rows[0] ?? null;
  if (row && Date.now() - row.last_seen_at.getTime() > TOUCH_INTERVAL_MS) {
    await query(`UPDATE sessions SET last_seen_at = now() WHERE id = $1`, [row.session_id]);
  }
  return row;
}

export async function deleteSession(sessionId: string, db?: Db) {
  await query(`DELETE FROM sessions WHERE id = $1`, [sessionId], db);
}

export async function revokeAllSessions(db: Db, userId: string) {
  await query(`DELETE FROM sessions WHERE user_id = $1`, [userId], db);
}

/** Optional housekeeping; correctness never depends on it. */
export async function purgeExpiredSessions() {
  await query(
    `DELETE FROM sessions s WHERE s.expires_at <= now() OR s.last_seen_at <= ${idleCutoff("$1", "$2")}`,
    [SESSION_IDLE_MS / 1000, PERSISTENT_IDLE_MS / 1000],
  );
}
