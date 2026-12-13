import { requireApiSession } from "@/server/auth/session";
import { json, readJson, requireIdempotencyKey, route } from "@/server/http";
import { limitWrites } from "@/server/rate-limit";
import { recordPaymentBatch } from "@/server/services/payments";
import { recordBatchSchema } from "@/server/validation";

/** Records payments against several of the caller's own shares atomically (ARCHITECTURE.md §9.3).
 *  The session names the payer; every allocation must belong to them. */
export const POST = route(async (req) => {
  const session = await requireApiSession(req, { csrf: true });
  const key = requireIdempotencyKey(req);
  await limitWrites(session.user.id);
  const { items } = recordBatchSchema.parse(await readJson(req));
  const result = await recordPaymentBatch(session.user.id, items, key);
  return json(result, result.replayed ? 200 : 201);
});
