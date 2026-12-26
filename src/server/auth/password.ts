import "server-only";
import { USER_PASSWORD_MIN } from "@/shared/password";
import { hash, verify } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";

// Argon2id baseline from ARCHITECTURE.md §4.1: ≥19 MiB memory, 2 iterations, parallelism 1.
// Benchmark on production hardware and raise via env if login stays comfortably fast.
const ARGON2ID = 2; // Algorithm.Argon2id (const enum; inlined for isolatedModules)
const options = {
  algorithm: ARGON2ID,
  memoryCost: Math.max(19_456, Number(process.env.ARGON2_MEMORY_KIB) || 19_456),
  timeCost: Math.max(2, Number(process.env.ARGON2_TIME_COST) || 2),
  parallelism: 1,
};

const TEMPORARY_PASSWORD_MIN = 15;
export const PASSWORD_MAX = 256;

/** Passwords are never trimmed or normalized; length is counted in code points. */
export function passwordProblem(password: string, kind: "temporary" | "user" = "temporary"): string | null {
  const minimum = kind === "user" ? USER_PASSWORD_MIN : TEMPORARY_PASSWORD_MIN;
  const length = [...password].length;
  if (length < minimum) return `Use at least ${minimum} characters. Try a long, unique passphrase.`;
  if (length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters.`;
  return null;
}

export function hashPassword(password: string): Promise<string> {
  // The library generates a fresh random salt and encodes algorithm, parameters, and salt.
  return hash(password, options);
}

export async function verifyPassword(encoded: string, password: string): Promise<boolean> {
  try {
    return await verify(encoded, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/** Spends the same work as a real verification for unknown accounts (timing parity). */
export async function dummyVerify(password: string): Promise<void> {
  dummyHash ??= hash(randomBytes(24).toString("base64url"), options);
  await verifyPassword(await dummyHash, password);
}
