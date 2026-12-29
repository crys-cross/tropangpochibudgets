import { requireApiSession } from "@/server/auth/session";
import { json, readJson, requireUuidParam, route } from "@/server/http";
import { limitInvites } from "@/server/rate-limit";
import { inviteMember } from "@/server/services/groups";
import { inviteSchema } from "@/server/validation";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireApiSession(req, { csrf: true });
  const id = requireUuidParam((await params).id, "group");
  await limitInvites(session.user.id);
  const { loginName } = inviteSchema.parse(await readJson(req));
  return json(await inviteMember(session.user.id, id, loginName));
});
