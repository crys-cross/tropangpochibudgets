import "server-only";
import type pg from "pg";
import { getConfig } from "../config";
import { isUniqueViolation, withTransaction } from "../db";
import { ApiError } from "../http";
import { safeEqual, sha256 } from "../auth/tokens";
import { requireRequestGroup, requireWritableGroup } from "./groups";
import { batchFingerprint, canonicalBatch, deriveItemKey } from "../batch-keys";
import type { BatchPaymentItem, BatchPaymentResult, PaymentResult, Tab } from "@/shared/dto";

// The parent is locked first. An edit may have replaced these shares while we waited.
const CURRENT_SHARE = `SELECT a.user_id, a.allocated_amount_minor
  FROM request_allocations a JOIN current_requests r
    ON r.id = a.request_id AND r.allocation_version = a.allocation_version
  WHERE a.id = $1 FOR UPDATE OF a`;

/** Canonical allocation/amount fingerprint for idempotent replays. */
const fingerprint = (allocationId: string, amountMinor: string) => sha256(JSON.stringify([allocationId, amountMinor]));

type PriorPayment = { id: string; payload_hash: Buffer; amount_minor: string; recorded_at: Date; allocation_id: string; recorder: string };

async function findPrior(c: pg.PoolClient, payerId: string, key: string): Promise<PriorPayment | null> {
  const { rows } = await c.query<PriorPayment>(
    `SELECT id, payload_hash, amount_minor, recorded_at, allocation_id, COALESCE(recorded_by, payer_user_id) AS recorder
       FROM payments WHERE payer_user_id = $1 AND idempotency_key = $2`,
    [payerId, key],
  );
  return rows[0] ?? null;
}

/** Call after locking the request rows: a cancelled request accepts no new payments. */
async function rejectCancelled(c: pg.PoolClient, requestIds: string[]) {
  const { rows } = await c.query<{ pay_name: string; request_id: string }>(
    `SELECT r.pay_name, r.id::text AS request_id
       FROM request_cancellations rc JOIN current_requests r ON r.id = rc.request_id
      WHERE rc.request_id = ANY($1::uuid[])
      ORDER BY r.id LIMIT 1`,
    [requestIds],
  );
  const hit = rows[0];
  if (hit) {
    throw new ApiError(409, "REQUEST_CANCELLED", `"${hit.pay_name}" was cancelled by the person who posted it, so no more payments can be recorded.`, {
      requestId: hit.request_id,
    });
  }
}

/** Fresh balances + status inside the current transaction. */
async function snapshot(c: pg.PoolClient, allocationId: string, requestId: string) {
  const { timezone } = getConfig();
  const alloc = await c.query<{ allocated_amount_minor: string; paid_minor: string; remaining_minor: string }>(
    `SELECT allocated_amount_minor, paid_minor, remaining_minor FROM allocation_balances WHERE allocation_id = $1`,
    [allocationId],
  );
  const req = await c.query<{
    pay_name: string;
    status: Tab;
    total_amount_minor: string;
    paid_minor: string;
    remaining_minor: string;
    settled_count: number;
    participant_count: number;
  }>(
    `SELECT rb.pay_name,
            pay_status(rb.all_settled, rb.due_date, (CURRENT_TIMESTAMP AT TIME ZONE $2)::date, rb.cancelled_at IS NOT NULL) AS status,
            rb.total_amount_minor, rb.paid_minor, rb.remaining_minor, rb.settled_count, rb.participant_count
       FROM request_balances rb WHERE rb.request_id = $1`,
    [requestId, timezone],
  );
  const a = alloc.rows[0]!;
  const r = req.rows[0]!;
  return {
    allocation: { allocationId, allocatedMinor: a.allocated_amount_minor, paidMinor: a.paid_minor, remainingMinor: a.remaining_minor },
    request: {
      id: requestId,
      payName: r.pay_name,
      status: r.status,
      totalMinor: r.total_amount_minor,
      paidMinor: r.paid_minor,
      remainingMinor: r.remaining_minor,
      settledCount: r.settled_count,
      participantCount: r.participant_count,
    },
  };
}

async function replay(c: pg.PoolClient, prior: PriorPayment, recorderId: string, hash: Buffer, requestId: string): Promise<PaymentResult> {
  if (prior.recorder !== recorderId || !safeEqual(prior.payload_hash, hash)) {
    throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "This submission key was already used for a different payment. Review and submit again.");
  }
  // Replays return the original payment; balances may reflect newer payments by others.
  return {
    replayed: true,
    payment: { id: prior.id, amountMinor: prior.amount_minor, recordedAt: prior.recorded_at.toISOString() },
    ...(await snapshot(c, prior.allocation_id, requestId)),
  };
}

/**
 * Records a payment against the caller's own allocation (ARCHITECTURE.md §9.2).
 * READ COMMITTED + explicit row locks: group, parent request, then the allocation.
 */
export async function recordPayment(payerId: string, allocationId: string, amountMinor: string, key: string): Promise<PaymentResult> {
  const hash = fingerprint(allocationId, amountMinor);
  const amount = BigInt(amountMinor);

  const attempt = () =>
    withTransaction(async (c) => {
      const link = await c.query<{ request_id: string }>(`SELECT request_id FROM request_allocations WHERE id = $1`, [allocationId]);
      const requestId = link.rows[0]?.request_id;
      if (!requestId) throw new ApiError(404, "NOT_FOUND", "That share does not exist.");

      await requireRequestGroup(c, payerId, requestId, true, "share");
      await c.query(`SELECT id FROM pay_requests WHERE id = $1 FOR UPDATE`, [requestId]);
      const alloc = await c.query<{ user_id: string; allocated_amount_minor: string }>(
        CURRENT_SHARE,
        [allocationId],
      );
      if (!alloc.rowCount) throw new ApiError(409, "STALE_SHARE", "This request was edited. Refresh your shares before paying.");
      if (alloc.rows[0]!.user_id !== payerId) {
        throw new ApiError(403, "NOT_YOUR_SHARE", "You can only record payments for your own share.");
      }

      // Idempotency is checked BEFORE the settled check, so a retry after full settlement replays.
      const prior = await findPrior(c, payerId, key);
      if (prior) return replay(c, prior, payerId, hash, requestId);
      await rejectCancelled(c, [requestId]);

      const paid = await c.query<{ paid: string }>(
        `SELECT COALESCE(SUM(amount_minor), 0)::bigint AS paid FROM payments WHERE allocation_id = $1`,
        [allocationId],
      );
      const remaining = BigInt(alloc.rows[0]!.allocated_amount_minor) - BigInt(paid.rows[0]!.paid);
      if (remaining === 0n) {
        throw new ApiError(409, "ALREADY_SETTLED", "Your share of this request is already fully recorded.", undefined);
      }
      if (amount > remaining) {
        throw new ApiError(409, "AMOUNT_EXCEEDS_REMAINING", "The payment exceeds your current remaining balance.", {
          amountMinor: "Review the refreshed balance.",
          remainingMinor: remaining.toString(),
        });
      }

      const ins = await c.query<{ id: string; recorded_at: Date }>(
        `INSERT INTO payments (allocation_id, payer_user_id, amount_minor, idempotency_key, payload_hash, recorded_by)
         VALUES ($1, $2, $3::bigint, $4, $5, $2)
         RETURNING id, recorded_at`,
        [allocationId, payerId, amountMinor, key, hash],
      );
      return {
        replayed: false,
        payment: { id: ins.rows[0]!.id, amountMinor, recordedAt: ins.rows[0]!.recorded_at.toISOString() },
        ...(await snapshot(c, allocationId, requestId)),
      } satisfies PaymentResult;
    });

  try {
    return await attempt();
  } catch (err) {
    if (isUniqueViolation(err, "payments_idempotency_unique")) {
      // Same key raced on another card/tab. The aborted transaction is gone; read the winner fresh.
      return withTransaction(async (c) => {
        const prior = await findPrior(c, payerId, key);
        if (!prior) throw err;
        const link = await c.query<{ request_id: string }>(`SELECT request_id FROM request_allocations WHERE id = $1`, [prior.allocation_id]);
        return replay(c, prior, payerId, hash, link.rows[0]!.request_id);
      });
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Batches (ARCHITECTURE.md §9.3): every item or none, one batch key.
// ---------------------------------------------------------------------------

type KeyedItem = BatchPaymentItem & { key: string; amount: bigint };

async function findBatchPriors(c: pg.PoolClient, payerId: string, items: KeyedItem[]): Promise<Map<string, PriorPayment>> {
  const { rows } = await c.query<PriorPayment & { idempotency_key: string }>(
    `SELECT id, payload_hash, amount_minor, recorded_at, allocation_id, COALESCE(recorded_by, payer_user_id) AS recorder, idempotency_key::text AS idempotency_key
       FROM payments WHERE payer_user_id = $1 AND idempotency_key = ANY($2::uuid[])`,
    [payerId, items.map((i) => i.key)],
  );
  return new Map(rows.map((r) => [r.idempotency_key, r]));
}

/** Returns the replayed batch if every derived key matches this batch; rejects any partial or
 *  mismatched reuse. Returns null when the key has never been used. */
async function replayBatch(
  c: pg.PoolClient,
  recorderId: string,
  payerId: string,
  items: KeyedItem[],
  hash: Buffer,
  requestOf: (allocationId: string) => Promise<string>,
): Promise<BatchPaymentResult | null> {
  const priors = await findBatchPriors(c, payerId, items);
  if (priors.size === 0) return null;
  const matched: PriorPayment[] = [];
  for (const item of items) {
    const p = priors.get(item.key);
    if (!p || p.recorder !== recorderId || p.allocation_id !== item.allocationId || !safeEqual(p.payload_hash, hash)) {
      throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "This submission key was already used for a different payment. Review and submit again.");
    }
    matched.push(p);
  }
  const results: PaymentResult[] = [];
  for (const p of matched) {
    results.push({
      replayed: true,
      payment: { id: p.id, amountMinor: p.amount_minor, recordedAt: p.recorded_at.toISOString() },
      ...(await snapshot(c, p.allocation_id, await requestOf(p.allocation_id))),
    });
  }
  return summarize(true, results);
}

function summarize(replayed: boolean, items: PaymentResult[]): BatchPaymentResult {
  const total = items.reduce((s, r) => s + BigInt(r.payment.amountMinor), 0n);
  const recordedAt = items.map((r) => r.payment.recordedAt).sort().at(-1)!;
  return { replayed, totalMinor: total.toString(), recordedAt, items };
}

/**
 * Records several payments against one member's allocations in ONE transaction. The payer is
 * always the shares' owner; the recorder is the caller, who may be paying for them (§9.3).
 * Locks the group, then parent requests in ascending ID order, then allocations in ascending ID order, so
 * overlapping batches serialize without deadlocks. Any failing item rejects the whole batch.
 */
export async function recordPaymentBatch(
  recorderId: string,
  payerId: string,
  input: readonly BatchPaymentItem[],
  batchKey: string,
): Promise<BatchPaymentResult> {
  const hash = batchFingerprint(input);
  // Respond in the caller's order; lock and hash in canonical order.
  const inOrder: KeyedItem[] = input.map((i) => {
    const allocationId = i.allocationId.toLowerCase();
    return { ...i, allocationId, amountMinor: i.amountMinor, key: deriveItemKey(batchKey, allocationId), amount: BigInt(i.amountMinor) };
  });
  const byAlloc = new Map(inOrder.map((i) => [i.allocationId, i]));
  const sorted = canonicalBatch(input).map((i) => byAlloc.get(i.allocationId)!);

  const linkLookup = (c: pg.PoolClient) => async (allocationId: string) => {
    const r = await c.query<{ request_id: string }>(`SELECT request_id FROM request_allocations WHERE id = $1`, [allocationId]);
    return r.rows[0]!.request_id;
  };

  const attempt = () =>
    withTransaction(async (c) => {
      const links = await c.query<{ id: string; request_id: string; group_id: string }>(
        `SELECT a.id::text AS id, a.request_id::text AS request_id, r.group_id::text AS group_id
           FROM request_allocations a JOIN pay_requests r ON r.id = a.request_id
           JOIN group_members m ON m.group_id = r.group_id AND m.user_id = $2 AND (m.left_at IS NULL OR r.created_at <= m.left_at)
          WHERE a.id = ANY($1::uuid[])`,
        [sorted.map((i) => i.allocationId), recorderId],
      );
      if (links.rows.length !== sorted.length) throw new ApiError(404, "NOT_FOUND", "That share does not exist.");
      // Shares the recorder can't see were left out above, so they look the same as missing ones.
      const groupIds = [...new Set(links.rows.map((r) => r.group_id))];
      if (groupIds.length > 1) throw new ApiError(404, "NOT_FOUND", "That share does not exist.");
      await requireWritableGroup(c, recorderId, groupIds[0]!, "share");
      const requestOf = new Map(links.rows.map((r) => [r.id, r.request_id]));

      const requestIds = [...new Set(links.rows.map((r) => r.request_id))].sort();
      for (const rid of requestIds) {
        await c.query(`SELECT id FROM pay_requests WHERE id = $1 FOR UPDATE`, [rid]);
      }
      const allocated = new Map<string, bigint>();
      for (const item of sorted) {
        const a = await c.query<{ user_id: string; allocated_amount_minor: string }>(
          CURRENT_SHARE,
          [item.allocationId],
        );
        if (!a.rowCount) throw new ApiError(409, "STALE_SHARE", "This request was edited. Refresh your shares before paying.");
        if (a.rows[0]!.user_id !== payerId) {
          throw new ApiError(403, "NOT_YOUR_SHARE", "Those shares don't all belong to the person you're paying for.");
        }
        allocated.set(item.allocationId, BigInt(a.rows[0]!.allocated_amount_minor));
      }

      // Idempotency before balance checks, so a retry after settlement replays.
      const replayed = await replayBatch(c, recorderId, payerId, inOrder, hash, async (id) => requestOf.get(id)!);
      if (replayed) return replayed;
      await rejectCancelled(c, requestIds);

      const paidRows = await c.query<{ allocation_id: string; paid: string }>(
        `SELECT allocation_id::text AS allocation_id, SUM(amount_minor)::bigint AS paid
           FROM payments WHERE allocation_id = ANY($1::uuid[]) GROUP BY allocation_id`,
        [sorted.map((i) => i.allocationId)],
      );
      const paid = new Map(paidRows.rows.map((r) => [r.allocation_id, BigInt(r.paid)]));
      for (const item of sorted) {
        const remaining = allocated.get(item.allocationId)! - (paid.get(item.allocationId) ?? 0n);
        if (remaining === 0n) {
          throw new ApiError(409, "ALREADY_SETTLED", "One of these shares is already fully recorded.", {
            allocationId: item.allocationId,
            remainingMinor: "0",
          });
        }
        if (item.amount > remaining) {
          throw new ApiError(409, "AMOUNT_EXCEEDS_REMAINING", "A payment exceeds your current remaining balance.", {
            allocationId: item.allocationId,
            remainingMinor: remaining.toString(),
            amountMinor: "Review the refreshed balance.",
          });
        }
        // Someone else may have just recorded the same payment, and it can't be undone.
        if (item.expectedRemainingMinor !== undefined && BigInt(item.expectedRemainingMinor) !== remaining) {
          throw new ApiError(409, "BALANCE_CHANGED", "A balance changed since you reviewed it.", {
            allocationId: item.allocationId,
            remainingMinor: remaining.toString(),
          });
        }
      }

      const inserted = new Map<string, { id: string; recorded_at: Date }>();
      for (const item of sorted) {
        const ins = await c.query<{ id: string; recorded_at: Date }>(
          `INSERT INTO payments (allocation_id, payer_user_id, amount_minor, idempotency_key, payload_hash, recorded_by)
           VALUES ($1, $2, $3::bigint, $4, $5, $6)
           RETURNING id, recorded_at`,
          [item.allocationId, payerId, item.amountMinor, item.key, hash, recorderId],
        );
        inserted.set(item.allocationId, ins.rows[0]!);
      }

      const results: PaymentResult[] = [];
      for (const item of inOrder) {
        const row = inserted.get(item.allocationId)!;
        results.push({
          replayed: false,
          payment: { id: row.id, amountMinor: item.amountMinor, recordedAt: row.recorded_at.toISOString() },
          ...(await snapshot(c, item.allocationId, requestOf.get(item.allocationId)!)),
        });
      }
      return summarize(false, results);
    });

  try {
    return await attempt();
  } catch (err) {
    if (isUniqueViolation(err, "payments_idempotency_unique")) {
      // A concurrent submission with the same batch key won. Read it fresh in a new transaction.
      return withTransaction(async (c) => {
        const replayed = await replayBatch(c, recorderId, payerId, inOrder, hash, linkLookup(c));
        if (!replayed) throw err;
        return replayed;
      });
    }
    throw err;
  }
}
