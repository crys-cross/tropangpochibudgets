import { requireApiSession } from "@/server/auth/session";
import { json, requireUuidParam, route } from "@/server/http";
import { limitWrites } from "@/server/rate-limit";
import { cancelRequest, getRequestDetail } from "@/server/services/requests";

type Ctx = { params: Promise<{ id: string }> };

// Cancelling is naturally idempotent (a second cancel changes nothing), so no key is needed.
export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireApiSession(req, { csrf: true });
  const id = requireUuidParam((await params).id, "request");
  await limitWrites(session.user.id);
  const { replayed } = await cancelRequest(session.user.id, id);
  return json({ request: await getRequestDetail(session.user.id, id), replayed });
});
