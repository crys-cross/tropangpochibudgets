import "server-only";
import { getContext } from "@netlify/functions";
import { query } from "./db";
import { ApiError } from "./http";
import { getConfig } from "./config";

/**
 * Database-backed fixed-window limiter, shared by every application instance.
 * Throws 429 with Retry-After when the bucket is full.
 */
export async function consumeRateLimit(key: string, limit: number, windowSeconds: number, message: string) {
  const { rows } = await query<{ hits: number; retry_after: number }>(
    `INSERT INTO rate_limit_buckets AS b (bucket_key, window_start, hits)
     VALUES ($1, now(), 1)
     ON CONFLICT (bucket_key) DO UPDATE SET
       hits = CASE WHEN b.window_start <= now() - make_interval(secs => $2) THEN 1 ELSE b.hits + 1 END,
       window_start = CASE WHEN b.window_start <= now() - make_interval(secs => $2) THEN now() ELSE b.window_start END
     RETURNING hits,
       GREATEST(1, CEIL(EXTRACT(EPOCH FROM (window_start + make_interval(secs => $2) - now()))))::int AS retry_after`,
    [key, windowSeconds],
  );
  const row = rows[0]!;
  if (row.hits > limit) {
    const minutes = Math.ceil(row.retry_after / 60);
    throw new ApiError(429, "RATE_LIMITED", `${message} Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`, undefined, {
      "Retry-After": String(row.retry_after),
    });
  }
}

/** Clears buckets after a success so legitimate use never accumulates toward a throttle. */
export async function resetRateLimit(...keys: string[]) {
  await query(`DELETE FROM rate_limit_buckets WHERE bucket_key = ANY($1::text[])`, [keys]);
}

/** The visitor's address as Netlify saw it, or null when not running on Netlify. */
function netlifyIp(): string | null {
  try {
    return getContext().ip || null;
  } catch {
    return null; // getContext() throws outside a Netlify request
  }
}

/** Client address for rate limiting. Netlify's own value comes first because visitors can't set
 *  it with a header. Elsewhere, X-Forwarded-For is only trusted behind a configured proxy. */
export function clientIp(req: Request): string {
  const ip = netlifyIp();
  if (ip) return ip;
  if (getConfig().trustProxy) {
    const xff = req.headers.get("x-forwarded-for");
    const first = xff?.split(",")[0]?.trim();
    if (first) return first;
  }
  return "direct";
}

/** Slows guessing login names through invites, across all of a member's groups. */
export const limitInvites = (userId: string) => consumeRateLimit(`invite:${userId}`, 10, 60, "You're inviting people very quickly.");

export const limitWrites = (userId: string) =>
  consumeRateLimit(`write:${userId}`, 60, 60, "You're saving changes very quickly.");
