import "server-only";
import { ApiError, isUuid } from "./http";

// Opaque keyset cursors: { scope, key, id } as base64url JSON. The scope binds a cursor to the
// filter it was issued for, so a Paid cursor can't be replayed against the Active tab.

export type Cursor = { scope: string; key: string; id: string };

export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify([c.scope, c.key, c.id])).toString("base64url");
}

export function decodeCursor(raw: string | null | undefined, scope: string, keyPattern: RegExp): Cursor | null {
  if (!raw) return null;
  try {
    if (raw.length > 400) throw new Error("too long");
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!Array.isArray(parsed) || parsed.length !== 3) throw new Error("shape");
    const [s, key, id] = parsed;
    if (s !== scope || typeof key !== "string" || !keyPattern.test(key) || !isUuid(id)) throw new Error("fields");
    return { scope: s, key, id };
  } catch {
    throw new ApiError(400, "INVALID_CURSOR", "That page link is no longer valid. Reload the list.");
  }
}

export const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
// PostgreSQL timestamptz text output, e.g. "2026-11-07 15:30:00.123456+00".
export const TIMESTAMP_KEY = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;
export const NAME_KEY = /^[\s\S]{1,100}$/;

export function pageSize(raw: string | null, fallback = 20, max = 100): number {
  if (raw === null) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, max);
}
