import "server-only";
import { createHash } from "node:crypto";
import type { BatchPaymentItem } from "@/shared/dto";

// Pure helpers for payment batches (ARCHITECTURE.md §9.3). Kept free of database imports so
// they can be unit tested directly.

/** Items lowercased and sorted by allocation ID: the canonical form for hashing and locking. */
export function canonicalBatch(items: readonly BatchPaymentItem[]): BatchPaymentItem[] {
  return items
    .map((i) => ({ allocationId: i.allocationId.toLowerCase(), amountMinor: i.amountMinor }))
    .sort((a, b) => (a.allocationId < b.allocationId ? -1 : a.allocationId > b.allocationId ? 1 : 0));
}

/** One fingerprint for the whole batch, independent of item order. Stored on every row of the batch. */
export function batchFingerprint(items: readonly BatchPaymentItem[]): Buffer {
  const canon = canonicalBatch(items).map((i) => [i.allocationId, i.amountMinor]);
  return createHash("sha256").update(JSON.stringify(["batch", canon])).digest();
}

/** Deterministic per-item idempotency key derived from the batch key, shaped as a v4 UUID so it
 *  fits the existing payments.idempotency_key column and unique constraint. */
export function deriveItemKey(batchKey: string, allocationId: string): string {
  const h = createHash("sha256").update(`pochi-batch:${batchKey.toLowerCase()}:${allocationId.toLowerCase()}`).digest();
  h[6] = (h[6]! & 0x0f) | 0x40; // version 4
  h[8] = (h[8]! & 0x3f) | 0x80; // RFC 4122 variant
  const hex = h.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}
