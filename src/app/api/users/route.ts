import { requireApiSession } from "@/server/auth/session";
import { pageSize } from "@/server/cursor";
import { json, route } from "@/server/http";
import { listDirectory } from "@/server/services/users";

export const GET = route(async (req) => {
  await requireApiSession(req);
  const url = new URL(req.url);
  const result = await listDirectory(url.searchParams.get("q") ?? "", url.searchParams.get("cursor"), pageSize(url.searchParams.get("limit"), 50, 100));
  return json(result);
});
