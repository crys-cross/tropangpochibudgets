import { requireApiSession } from "@/server/auth/session";
import { pageSize } from "@/server/cursor";
import { json, route } from "@/server/http";
import { listPayable } from "@/server/services/requests";

export const GET = route(async (req) => {
  const session = await requireApiSession(req);
  const url = new URL(req.url);
  return json(await listPayable(session.user.id, url.searchParams.get("cursor"), pageSize(url.searchParams.get("limit"))));
});
