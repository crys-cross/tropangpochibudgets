import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getConfig } from "../config";
import { ApiError } from "../http";
import { findLiveSession, type IssuedSession, type SessionRow } from "./sessions-db";
import { safeEqual, safeEqualStrings, sha256 } from "./tokens";
import type { Me } from "@/shared/dto";

export function cookieNames() {
  // __Host- cookies require Secure + Path=/ + no Domain, so they are production-only.
  return getConfig().isProduction
    ? { session: "__Host-session", csrf: "__Host-csrf", prelogin: "__Host-prelogin" }
    : { session: "pochi_session", csrf: "pochi_csrf", prelogin: "pochi_prelogin" };
}

export async function setSessionCookies(issued: IssuedSession) {
  const jar = await cookies();
  const names = cookieNames();
  const secure = getConfig().isProduction;
  // "Keep me signed in" sessions survive a browser restart; others are browser-session cookies
  // (no Max-Age) that the browser drops on close. The server enforces expiry either way.
  const maxAge = issued.persistent ? Math.floor((issued.expiresAt.getTime() - Date.now()) / 1000) : undefined;
  // Replaces any existing login cookie; a pre-login identifier is never reused.
  jar.set(names.session, issued.token, { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge });
  // Session-bound CSRF token: readable by same-origin script, verified against the session's hash.
  jar.set(names.csrf, issued.csrfToken, { httpOnly: false, secure, sameSite: "strict", path: "/", maxAge });
  jar.set(names.prelogin, "", { httpOnly: true, secure, sameSite: "strict", path: "/", maxAge: 0 });
}

export async function clearSessionCookies() {
  const jar = await cookies();
  const names = cookieNames();
  const secure = getConfig().isProduction;
  jar.set(names.session, "", { httpOnly: true, secure, sameSite: "lax", path: "/", maxAge: 0 });
  jar.set(names.csrf, "", { httpOnly: false, secure, sameSite: "strict", path: "/", maxAge: 0 });
}

export type CurrentSession = { id: string; csrfTokenHash: Buffer; persistent: boolean; user: Me };

/** Per-request cached session lookup. */
export const getCurrentSession = cache(async (): Promise<CurrentSession | null> => {
  const token = (await cookies()).get(cookieNames().session)?.value;
  if (!token || token.length > 128) return null;
  const row: SessionRow | null = await findLiveSession(token);
  if (!row) return null;
  return {
    id: row.session_id,
    csrfTokenHash: row.csrf_token_hash,
    persistent: row.persistent,
    user: { id: row.user_id, displayName: row.display_name, mustChangePassword: row.must_change_password },
  };
});

/** Rejects cross-site writes: Origin must exactly match the configured application origin. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const site = req.headers.get("sec-fetch-site");
  if (!origin || origin !== getConfig().appOrigin || (site && site !== "same-origin")) {
    throw new ApiError(403, "INVALID_ORIGIN", "This request did not come from the app. Reload the page and try again.");
  }
}

function assertCsrf(req: Request, session: CurrentSession) {
  const sent = req.headers.get("x-csrf-token");
  if (!sent || sent.length > 128 || !safeEqual(sha256(sent), session.csrfTokenHash)) {
    throw new ApiError(403, "INVALID_CSRF", "Your security token expired. Reload the page and try again.");
  }
}

/** Pre-login CSRF: double-submit token from GET /api/auth/csrf plus the Origin check. */
export async function assertPreloginCsrf(req: Request) {
  assertSameOrigin(req);
  const sent = req.headers.get("x-csrf-token");
  const cookie = (await cookies()).get(cookieNames().prelogin)?.value;
  if (!sent || !cookie || sent.length > 128 || !safeEqualStrings(sent, cookie)) {
    throw new ApiError(403, "INVALID_CSRF", "Your login form expired. Reload the page and try again.");
  }
}

type ApiGuard = { csrf?: boolean; allowRestricted?: boolean };

/** Authentication + (optionally) CSRF for API routes. Authorization still happens in services. */
export async function requireApiSession(req: Request, opts: ApiGuard = {}): Promise<CurrentSession> {
  if (opts.csrf) assertSameOrigin(req);
  const session = await getCurrentSession();
  if (!session) throw new ApiError(401, "UNAUTHENTICATED", "Your session ended. Log in again.");
  if (session.user.mustChangePassword && !opts.allowRestricted) {
    throw new ApiError(403, "PASSWORD_CHANGE_REQUIRED", "Change your password before continuing.");
  }
  if (opts.csrf) assertCsrf(req, session);
  return session;
}

/** Validates a post-login redirect target: same-origin relative path only. */
export function safeNextPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string" || raw.length > 512) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return "/";
  try {
    const base = "http://pochi.invalid";
    const url = new URL(raw, base);
    if (url.origin !== base || url.pathname.startsWith("/api/") || url.pathname === "/login") return "/";
    return url.pathname + url.search;
  } catch {
    return "/";
  }
}

/** Page guard: redirects to login or the forced password change. */
export async function requirePageSession(currentPath: string, opts: { allowRestricted?: boolean } = {}) {
  const session = await getCurrentSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(safeNextPath(currentPath))}`);
  if (session.user.mustChangePassword && !opts.allowRestricted) redirect("/change-password");
  // Touch request headers so every authenticated page renders dynamically (never cached/shared).
  await headers();
  return session;
}
