import { requireApiSession } from "@/server/auth/session";
import { json, readJson, requireIdempotencyKey, requireUuidParam, route } from "@/server/http";
import { limitWrites } from "@/server/rate-limit";
import { recordPayment } from "@/server/services/payments";
import { recordPaymentSchema } from "@/server/validation";

type Ctx = { params: Promise<{ id: string }> };

/** The URL names the allocation; the session names the payer. Never trusted from the body. */
export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireApiSession(req, { csrf: true });
  const allocationId = requireUuidParam((await params).id, "share");
  const key = requireIdempotencyKey(req);
  await limitWrites(session.user.id);
  const { amountMinor } = recordPaymentSchema.parse(await readJson(req));
  const result = await recordPayment(session.user.id, allocationId, amountMinor, key);
  return json(result, result.replayed ? 200 : 201);
});
