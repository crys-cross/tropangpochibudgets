import { requireApiSession } from "@/server/auth/session";
import { editRequestSchema } from "@/server/validation";
import { limitWrites } from "@/server/rate-limit";
import { json, readJson, requireUuidParam, route } from "@/server/http";
import { editRequest, getRequestDetail } from "@/server/services/requests";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (req, { params }) => {
  const session = await requireApiSession(req);
  const id = requireUuidParam((await params).id, "request");
  const historyCursor = new URL(req.url).searchParams.get("historyCursor");
  return json(await getRequestDetail(session.user.id, id, historyCursor));
});

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireApiSession(req, { csrf: true });
  const id = requireUuidParam((await params).id, "request");
  await limitWrites(session.user.id);
  await editRequest(session.user.id, id, editRequestSchema.parse(await readJson(req)));
  return json({ request: await getRequestDetail(session.user.id, id) });
});
