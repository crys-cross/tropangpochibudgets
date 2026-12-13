import { cookies } from "next/headers";
import { cookieNames } from "@/server/auth/session";
import { newToken } from "@/server/auth/tokens";
import { getConfig } from "@/server/config";
import { json, route } from "@/server/http";

/** Issues the pre-login CSRF token (double-submit cookie + header, plus Origin checks). */
export const GET = route(async () => {
  const token = newToken();
  (await cookies()).set(cookieNames().prelogin, token, {
    httpOnly: true,
    secure: getConfig().isProduction,
    sameSite: "strict",
    path: "/",
    maxAge: 30 * 60,
  });
  return json({ csrfToken: token });
});
