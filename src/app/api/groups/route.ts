import { requireApiSession } from "@/server/auth/session";
import { json, readJson, requireIdempotencyKey, route } from "@/server/http";
import { limitWrites } from "@/server/rate-limit";
import { createGroup, listGroups } from "@/server/services/groups";
import { createGroupSchema } from "@/server/validation";

export const GET = route(async (req) => {
  const session = await requireApiSession(req);
  return json({ groups: await listGroups(session.user.id) });
});

export const POST = route(async (req) => {
  const session = await requireApiSession(req, { csrf: true });
  const key = requireIdempotencyKey(req);
  await limitWrites(session.user.id);
  const { name } = createGroupSchema.parse(await readJson(req));
  const result = await createGroup(session.user.id, name, key);
  return json(result, result.replayed ? 200 : 201);
});
