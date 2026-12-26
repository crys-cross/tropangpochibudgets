import "server-only";
import { query, withTransaction } from "../db";
import { ApiError } from "../http";
import { consumeRateLimit, resetRateLimit } from "../rate-limit";
import { dummyVerify, hashPassword, passwordProblem, verifyPassword } from "../auth/password";
import { createSession, deleteSession, revokeAllSessions } from "../auth/sessions-db";
import { clearSessionCookies, setSessionCookies, type CurrentSession } from "../auth/session";
import { LOGIN_NAME_RE, normalizeLoginName } from "../validation";
import type { Me } from "@/shared/dto";

const GENERIC_LOGIN_FAILURE = "Invalid login name or password";

export async function login(ip: string, rawLoginName: string, password: string, remember = false): Promise<Me> {
  const loginName = normalizeLoginName(rawLoginName);
  const LIMIT_MSG = "Too many login attempts.";
  const pairKey = `login:pair:${ip}:${loginName.slice(0, 64)}`;
  const nameKey = `login:name:${loginName.slice(0, 64)}`;
  // Temporary throttles only — never a permanent lockout someone else could trigger.
  await consumeRateLimit(`login:ip:${ip}`, 60, 15 * 60, LIMIT_MSG);
  await consumeRateLimit(pairKey, 8, 15 * 60, LIMIT_MSG);
  await consumeRateLimit(nameKey, 30, 15 * 60, LIMIT_MSG);

  const fail = () => new ApiError(401, "INVALID_CREDENTIALS", GENERIC_LOGIN_FAILURE);

  if (!LOGIN_NAME_RE.test(loginName)) {
    await dummyVerify(password);
    throw fail();
  }
  const { rows } = await query<{ id: string; display_name: string; password_hash: string; must_change_password: boolean; is_active: boolean }>(
    `SELECT id, display_name, password_hash, must_change_password, is_active FROM users WHERE login_name = $1`,
    [loginName],
  );
  const user = rows[0];
  if (!user) {
    await dummyVerify(password);
    throw fail();
  }
  const ok = await verifyPassword(user.password_hash, password);
  if (!ok || !user.is_active) throw fail();
  await resetRateLimit(pairKey, nameKey);

  const issued = await withTransaction((c) => createSession(c, user.id, { persistent: remember }));
  await setSessionCookies(issued);
  return { id: user.id, displayName: user.display_name, mustChangePassword: user.must_change_password };
}

export async function logout(session: CurrentSession | null) {
  if (session) await deleteSession(session.id);
  await clearSessionCookies();
}

export async function changePassword(session: CurrentSession, currentPassword: string, newPassword: string): Promise<Me> {
  await consumeRateLimit(`pwchange:${session.user.id}`, 10, 15 * 60, "Too many password change attempts.");

  const { rows } = await query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = $1 AND is_active`, [session.user.id]);
  const current = rows[0];
  if (!current || !(await verifyPassword(current.password_hash, currentPassword))) {
    throw new ApiError(422, "CURRENT_PASSWORD_INCORRECT", "Your current password is incorrect.", {
      currentPassword: "This doesn't match your current password.",
    });
  }
  const problem = passwordProblem(newPassword, "user");
  if (problem) throw new ApiError(422, "WEAK_PASSWORD", problem, { newPassword: problem });
  if (newPassword === currentPassword) {
    throw new ApiError(422, "PASSWORD_UNCHANGED", "Choose a password different from your current one.", {
      newPassword: "Choose a different password.",
    });
  }

  const newHash = await hashPassword(newPassword);
  // Atomically: new hash, clear the first-login flag, revoke every session, issue a fresh one
  // that keeps this session's "keep me signed in" choice.
  const issued = await withTransaction(async (c) => {
    await c.query(`UPDATE users SET password_hash = $2, must_change_password = false, updated_at = now() WHERE id = $1`, [
      session.user.id,
      newHash,
    ]);
    await revokeAllSessions(c, session.user.id);
    return createSession(c, session.user.id, { persistent: session.persistent });
  });
  await setSessionCookies(issued);
  return { ...session.user, mustChangePassword: false };
}
