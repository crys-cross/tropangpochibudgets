import { requireApiSession } from "@/server/auth/session";
import { publicSettings } from "@/server/config";
import { json, route } from "@/server/http";

export const GET = route(async (req) => {
  const session = await requireApiSession(req, { allowRestricted: true });
  return json({ user: session.user, settings: publicSettings() });
});
