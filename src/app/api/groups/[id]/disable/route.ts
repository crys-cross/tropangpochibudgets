import { requireApiSession } from "@/server/auth/session";
import { json, requireUuidParam, route } from "@/server/http";
import { limitWrites } from "@/server/rate-limit";
import { disableGroup } from "@/server/services/groups";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireApiSession(req, { csrf: true });
  const id = requireUuidParam((await params).id, "group");
  await limitWrites(session.user.id);
  await disableGroup(session.user.id, id);
  return json({ ok: true });
});
