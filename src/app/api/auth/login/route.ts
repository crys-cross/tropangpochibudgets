import { assertPreloginCsrf } from "@/server/auth/session";
import { json, readJson, route } from "@/server/http";
import { clientIp } from "@/server/rate-limit";
import { login } from "@/server/services/auth";
import { loginSchema } from "@/server/validation";

export const POST = route(async (req) => {
  await assertPreloginCsrf(req);
  const body = loginSchema.parse(await readJson(req));
  const user = await login(clientIp(req), body.loginName, body.password, body.remember === true);
  return json({ user });
});
