import { requireApiSession } from "@/server/auth/session";
import { pageSize } from "@/server/cursor";
import { ApiError, json, requireGroupParam, route } from "@/server/http";
import { listDirectory } from "@/server/services/users";
import type { DirectoryPurpose } from "@/shared/dto";

const PURPOSES: DirectoryPurpose[] = ["members", "payers", "filter"];

export const GET = route(async (req) => {
  const session = await requireApiSession(req);
  const url = new URL(req.url);
  const purpose = (url.searchParams.get("for") ?? "members") as DirectoryPurpose;
  if (!PURPOSES.includes(purpose)) throw new ApiError(400, "INVALID_FILTER", "Unknown list of people.");
  const q = url.searchParams;
  return json(await listDirectory(session.user.id, requireGroupParam(url), purpose, q.get("q") ?? "", q.get("cursor"), pageSize(q.get("limit"), 50, 100)));
});
