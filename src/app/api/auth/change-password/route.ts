import { requireApiSession } from "@/server/auth/session";
import { json, readJson, route } from "@/server/http";
import { changePassword } from "@/server/services/auth";
import { changePasswordSchema } from "@/server/validation";

export const POST = route(async (req) => {
  const session = await requireApiSession(req, { csrf: true, allowRestricted: true });
  const body = changePasswordSchema.parse(await readJson(req));
  const user = await changePassword(session, body.currentPassword, body.newPassword);
  return json({ user });
});
