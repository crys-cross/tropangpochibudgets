import { assertSameOrigin, getCurrentSession, requireApiSession } from "@/server/auth/session";
import { json, route } from "@/server/http";
import { logout } from "@/server/services/auth";

export const POST = route(async (req) => {
  assertSameOrigin(req);
  const existing = await getCurrentSession();
  // A live session must present its CSRF token; a dead one just gets its cookies cleared.
  const session = existing ? await requireApiSession(req, { csrf: true, allowRestricted: true }) : null;
  await logout(session);
  return json({ ok: true });
});
