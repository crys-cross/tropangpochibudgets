// Allocation math shared by the REQUEST PAY preview and the server, so both always agree.

export type Allocation = { userId: string; amountMinor: bigint };

/** UUID text order. Lowercase canonical UUIDs compare the same way in JS and PostgreSQL. */
export function sortUserIds(ids: string[]): string[] {
  return [...ids].map((id) => id.toLowerCase()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export type EvenSplitResult =
  | { ok: true; allocations: Allocation[]; extraUnitUserIds: string[] }
  | { ok: false; error: string };

/**
 * total T across N participants: everyone gets T div N; the first T mod N participants
 * (by UUID text ascending) get one extra minor unit. Rejects T < N.
 */
export function evenSplit(totalMinor: bigint, userIds: string[]): EvenSplitResult {
  const ids = sortUserIds(userIds);
  if (ids.length === 0) return { ok: false, error: "Choose at least one person." };
  if (new Set(ids).size !== ids.length) return { ok: false, error: "Each person can only be added once." };
  const n = BigInt(ids.length);
  if (totalMinor < n) {
    return {
      ok: false,
      error: "The total is too small to give everyone at least the smallest unit. Use fewer people or a larger total.",
    };
  }
  const base = totalMinor / n;
  const remainder = Number(totalMinor % n);
  const allocations = ids.map((userId, i) => ({ userId, amountMinor: base + (i < remainder ? 1n : 0n) }));
  return { ok: true, allocations, extraUnitUserIds: ids.slice(0, remainder) };
}

export type CustomCheck =
  | { ok: true; allocations: Allocation[] }
  | { ok: false; error: string; differenceMinor: bigint };

/** Every participant needs a positive amount and the shares must sum exactly to the total. */
export function checkCustomSplit(totalMinor: bigint, allocations: Allocation[]): CustomCheck {
  const sorted = [...allocations]
    .map((a) => ({ ...a, userId: a.userId.toLowerCase() }))
    .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
  const sum = sorted.reduce((acc, a) => acc + a.amountMinor, 0n);
  const differenceMinor = totalMinor - sum;
  if (sorted.length === 0) return { ok: false, error: "Choose at least one person.", differenceMinor };
  if (new Set(sorted.map((a) => a.userId)).size !== sorted.length) {
    return { ok: false, error: "Each person can only be added once.", differenceMinor };
  }
  if (sorted.some((a) => a.amountMinor <= 0n)) {
    return { ok: false, error: "Every share must be more than zero.", differenceMinor };
  }
  if (differenceMinor !== 0n) {
    return {
      ok: false,
      error: differenceMinor > 0n ? "Some of the total is not assigned yet." : "Shares add up to more than the total.",
      differenceMinor,
    };
  }
  return { ok: true, allocations: sorted };
}
