import { requireApiSession } from "@/server/auth/session";
import { pageSize } from "@/server/cursor";
import { json, requireGroupParam, requireUuidParam, route } from "@/server/http";
import { listPayable } from "@/server/services/requests";

/** One member's open shares in a group: the caller's, or `owner`'s when paying for someone else. */
export const GET = route(async (req) => {
  const session = await requireApiSession(req);
  const url = new URL(req.url);
  const q = url.searchParams;
  const owner = q.has("owner") ? requireUuidParam(q.get("owner")!, "person") : session.user.id;
  const allocation = q.has("allocation") ? requireUuidParam(q.get("allocation")!, "share") : null;
  return json(await listPayable(session.user.id, requireGroupParam(url), owner, q.get("cursor"), pageSize(q.get("limit")), allocation));
});
