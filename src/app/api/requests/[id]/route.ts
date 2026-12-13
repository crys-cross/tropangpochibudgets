import { requireApiSession } from "@/server/auth/session";
import { json, requireUuidParam, route } from "@/server/http";
import { getRequestDetail } from "@/server/services/requests";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (req, { params }) => {
  const session = await requireApiSession(req);
  const id = requireUuidParam((await params).id, "request");
  const historyCursor = new URL(req.url).searchParams.get("historyCursor");
  return json(await getRequestDetail(session.user.id, id, historyCursor));
});
