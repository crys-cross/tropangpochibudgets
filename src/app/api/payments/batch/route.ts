import { requireApiSession } from "@/server/auth/session";
import { json, readJson, requireIdempotencyKey, route } from "@/server/http";
import { limitWrites } from "@/server/rate-limit";
import { recordPaymentBatch } from "@/server/services/payments";
import { recordBatchSchema } from "@/server/validation";

/** Records payments against several of one member's shares atomically (ARCHITECTURE.md §9.3).
 *  The session names the recorder; `ownerId` is checked against the shares themselves. */
export const POST = route(async (req) => {
  const session = await requireApiSession(req, { csrf: true });
  const key = requireIdempotencyKey(req);
  await limitWrites(session.user.id);
  const { ownerId, items } = recordBatchSchema.parse(await readJson(req));
  const result = await recordPaymentBatch(session.user.id, ownerId, items, key);
  return json(result, result.replayed ? 200 : 201);
});
