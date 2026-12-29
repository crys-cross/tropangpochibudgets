import { requireApiSession } from "@/server/auth/session";
import { pageSize } from "@/server/cursor";
import { ApiError, isUuid, json, readJson, requireGroupParam, requireIdempotencyKey, route } from "@/server/http";
import { limitWrites } from "@/server/rate-limit";
import { createRequest, getRequestDetail, listRequests, type RequestFilter } from "@/server/services/requests";
import { createRequestSchema } from "@/server/validation";
import { isCalendarDate } from "@/shared/dates";
import { TABS, type Tab } from "@/shared/dto";

export const GET = route(async (req) => {
  const session = await requireApiSession(req);
  const url = new URL(req.url);
  const rawTab = url.searchParams.get("tab");
  const tab: Tab = TABS.includes(rawTab as Tab) ? (rawTab as Tab) : "active";
  const filter = parseFilter(url.searchParams);
  const list = await listRequests(session.user.id, requireGroupParam(url), tab, url.searchParams.get("cursor"), pageSize(url.searchParams.get("limit")), filter);
  return json(list);
});

export const POST = route(async (req) => {
  const session = await requireApiSession(req, { csrf: true });
  const key = requireIdempotencyKey(req);
  await limitWrites(session.user.id);
  const input = createRequestSchema.parse(await readJson(req));
  const { id, replayed } = await createRequest(session.user.id, requireGroupParam(new URL(req.url)), input, key);
  const detail = await getRequestDetail(session.user.id, id);
  return json({ request: detail, replayed }, replayed ? 200 : 201);
});

function parseFilter(q: URLSearchParams): RequestFilter {
  const from = q.get("from") || null;
  const to = q.get("to") || null;
  const userId = q.get("user") || null;
  if (from !== null && !isCalendarDate(from)) throw new ApiError(400, "INVALID_FILTER", "The start date isn't a valid date.");
  if (to !== null && !isCalendarDate(to)) throw new ApiError(400, "INVALID_FILTER", "The end date isn't a valid date.");
  if (from && to && from > to) throw new ApiError(400, "INVALID_FILTER", "The start date must be on or before the end date.");
  if (userId !== null && !isUuid(userId)) throw new ApiError(400, "INVALID_FILTER", "That person isn't in the group.");
  const direction = q.get("direction") ?? "all";
  if (direction !== "all" && direction !== "requested" && direction !== "to-pay") {
    throw new ApiError(400, "INVALID_FILTER", "Choose a valid direction.");
  }
  return { from, to, direction, userId: userId?.toLowerCase() ?? null };
}
