import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** 32 bytes of CSPRNG output, URL-safe. */
export const newToken = () => randomBytes(32).toString("base64url");

/** A fast hash is right for high-entropy random tokens (never for human passwords). */
export const sha256 = (value: string | Buffer) => createHash("sha256").update(value).digest();

export function safeEqual(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

export function safeEqualStrings(a: string, b: string): boolean {
  return safeEqual(sha256(a), sha256(b));
}
