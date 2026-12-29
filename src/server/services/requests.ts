import "server-only";
import type pg from "pg";
import { getConfig } from "../config";
import { isUniqueViolation, withSnapshot, withTransaction } from "../db";
import { ApiError } from "../http";
import { sha256, safeEqual } from "../auth/tokens";
import { DATE_KEY, TIMESTAMP_KEY, decodeCursor, encodeCursor } from "../cursor";
import type { CreateRequestInput, EditRequestInput } from "../validation";
import { assertWritable, requireGroup, requireRequestGroup, requireWritableGroup, toGroup, type Access } from "./groups";
import { checkCustomSplit, evenSplit, sortUserIds, type Allocation } from "@/shared/split";
import type {
  BalanceLine,
  Direction,
  MySummary,
  PayCard,
  PayableList,
  Participant,
  PaymentEntry,
  RequestDetail,
  RequestList,
  Tab,
  TabCounts,
} from "@/shared/dto";

// ---------------------------------------------------------------------------
// Shared query pieces. Status comes from the pay_status() SQL function and the
// request_balances view, so counts, filters, details and POST PAY share one rule.
// $1 is always the application timezone. Every query is limited to one group.
// ---------------------------------------------------------------------------
/** Call last: it adds the group (and when the viewer left it) to the end of params. */
function statusCte(params: unknown[], access: Access): string {
  params.push(access.id, access.leftAt);
  const [group, left] = [`$${params.length - 1}::uuid`, `$${params.length}::timestamptz`];
  return `
  WITH bt AS (SELECT (CURRENT_TIMESTAMP AT TIME ZONE $1)::date AS today),
  s AS (
    SELECT rb.*, rb.effective_requester_id AS requester_id,
           pay_status(rb.all_settled, rb.due_date, bt.today, rb.cancelled_at IS NOT NULL) AS status
    FROM request_balances rb CROSS JOIN bt
    JOIN pay_requests pr ON pr.id = rb.request_id
    WHERE pr.group_id = ${group} AND (${left} IS NULL OR pr.created_at <= ${left})
  )`;
}

const CARD_SELECT = `
  SELECT s.request_id AS id, s.revision, s.requester_id, s.pay_name, s.description, s.due_date, s.currency,
         s.total_amount_minor, s.paid_minor, s.remaining_minor, s.status,
         s.settled_count, s.participant_count, s.settled_at, s.settled_at::text AS settled_at_key,
         s.split_mode, s.created_at, s.created_by, s.cancelled_at, s.cancelled_at::text AS cancelled_at_key,
         u.display_name AS creator_name, recipient.display_name AS requester_name,
         s.requester_id <> s.created_by AS delegated, cu.display_name AS cancelled_by_name,
         my.allocation_id AS my_allocation_id, my.allocated_amount_minor AS my_allocated,
         my.paid_minor AS my_paid, my.remaining_minor AS my_remaining,
         EXISTS (SELECT 1 FROM allocation_balances o
                  WHERE o.request_id = s.request_id AND o.user_id <> $2 AND o.remaining_minor > 0) AS others_owe
    FROM s
    JOIN users u ON u.id = s.created_by
    JOIN users recipient ON recipient.id = s.requester_id
    LEFT JOIN users cu ON cu.id = s.cancelled_by
    LEFT JOIN allocation_balances my ON my.request_id = s.request_id AND my.user_id = $2`;

type CardRow = {
  revision: number;
  requester_id: string;
  id: string;
  pay_name: string;
  description: string;
  due_date: string;
  currency: string;
  total_amount_minor: string;
  paid_minor: string;
  remaining_minor: string;
  status: Tab;
  settled_count: number;
  participant_count: number;
  settled_at: Date | null;
  settled_at_key: string | null;
  split_mode: "even" | "custom";
  created_at: Date;
  created_by: string;
  cancelled_at: Date | null;
  cancelled_at_key: string | null;
  cancelled_by_name: string | null;
  creator_name: string;
  requester_name: string;
  delegated: boolean;
  my_allocation_id: string | null;
  my_allocated: string | null;
  my_paid: string | null;
  my_remaining: string | null;
  others_owe: boolean;
};

const PREVIEW_CHARS = 160;

function toCard(r: CardRow, access: Access): PayCard {
  const desc = r.description;
  return {
    id: r.id,
    payName: r.pay_name,
    descriptionPreview: [...desc].length > PREVIEW_CHARS ? [...desc].slice(0, PREVIEW_CHARS).join("").trimEnd() + "…" : desc,
    creatorName: r.creator_name,
    requesterName: r.requester_name,
    delegated: r.delegated,
    dueDate: r.due_date,
    currency: r.currency.trim(),
    totalMinor: r.total_amount_minor,
    paidMinor: r.paid_minor,
    remainingMinor: r.remaining_minor,
    status: r.status,
    settledCount: r.settled_count,
    participantCount: r.participant_count,
    settledAt: r.settled_at ? r.settled_at.toISOString() : null,
    createdAt: r.created_at.toISOString(),
    cancelledAt: r.cancelled_at ? r.cancelled_at.toISOString() : null,
    cancelledByName: r.cancelled_by_name,
    myShare: r.my_allocation_id
      ? {
          allocationId: r.my_allocation_id,
          allocatedMinor: r.my_allocated!,
          paidMinor: r.my_paid!,
          remainingMinor: r.my_remaining!,
        }
      : null,
    canPayForOthers: access.state === "active" && r.others_owe && (r.status === "active" || r.status === "overdue"),
  };
}

async function businessDate(c: pg.PoolClient, tz: string): Promise<string> {
  const { rows } = await c.query<{ d: string }>(`SELECT to_char((CURRENT_TIMESTAMP AT TIME ZONE $1)::date, 'YYYY-MM-DD') AS d`, [tz]);
  return rows[0]!.d;
}

// ---------------------------------------------------------------------------
// Dashboard list
// ---------------------------------------------------------------------------
export type RequestFilter = { direction?: Direction; from: string | null; to: string | null; userId: string | null };
export const NO_FILTER: RequestFilter = { from: null, to: null, userId: null };

function isFiltered(f: RequestFilter) {
  return f.from !== null || f.to !== null || f.userId !== null || (f.direction ?? "all") !== "all";
}

/** SQL conditions on `s` for a filter; pushes its values onto params. Dates compare the
 *  request's calendar due date. The person filter matches
 *  requests in their name and/or their own shares. Without a person, every request has both a
 *  requester and payers, so direction only changes how the balances are grouped. */
function filterSql(f: RequestFilter, params: unknown[]): string {
  const parts: string[] = [];
  if (f.from) {
    params.push(f.from);
    parts.push(`s.due_date >= $${params.length}::date`);
  }
  if (f.to) {
    params.push(f.to);
    parts.push(`s.due_date <= $${params.length}::date`);
  }
  if (f.userId) {
    params.push(f.userId);
    const p = `$${params.length}::uuid`;
    const requested = `s.requester_id = ${p}`;
    // Open tabs mirror Post Pay: settling your share removes it even while others still owe.
    const owes = `EXISTS (SELECT 1 FROM allocation_balances fa
      WHERE fa.request_id = s.request_id AND fa.user_id = ${p}
        AND (s.status IN ('paid', 'cancelled') OR fa.remaining_minor > 0))`;
    parts.push(f.direction === "requested" ? requested : f.direction === "to-pay" ? owes : `(${requested} OR ${owes})`);
  }
  return parts.map((x) => ` AND ${x}`).join("");
}

export async function listRequests(
  viewerId: string,
  groupId: string,
  tab: Tab,
  rawCursor: string | null,
  limit: number,
  filter: RequestFilter = NO_FILTER,
): Promise<RequestList> {
  const { timezone } = getConfig();
  const filtered = isFiltered(filter);
  const role = filter.direction && filter.direction !== "all" ? `:${filter.direction}` : "";
  // Date-filtered cursors issued before the switch from posted dates must not be reused.
  const scope = `${groupId}:tab:${tab}:${filter.from || filter.to ? "due:" : ""}${filter.from ?? ""}:${filter.to ?? ""}:${filter.userId ?? ""}${role}`;
  // A cursor from another tab or filter is rejected, never reinterpreted.
  const byTime = tab === "paid" || tab === "cancelled";

  return withSnapshot(async (c) => {
    const access = await requireGroup(c, viewerId, groupId);
    const cursor = decodeCursor(rawCursor, scope, byTime ? TIMESTAMP_KEY : DATE_KEY);
    const today = await businessDate(c, timezone);

    const countParams: unknown[] = [timezone];
    const countWhere = filterSql(filter, countParams);
    const countRows = await c.query<{ status: Tab; n: number }>(
      `${statusCte(countParams, access)} SELECT status, COUNT(*)::int AS n FROM s WHERE TRUE ${countWhere} GROUP BY status`,
      countParams,
    );
    const counts: TabCounts = { active: 0, overdue: 0, paid: 0, cancelled: 0 };
    for (const r of countRows.rows) counts[r.status] = r.n;

    // Sum allocations, not bill totals. A self-share matches both roles but contributes once.
    let balances: BalanceLine[] = [];
    if (filtered) {
      const values: unknown[] = [timezone, tab, filter.userId, filter.direction ?? "all"];
      const dates = filterSql({ ...filter, userId: null }, values);
      balances = (await c.query<BalanceLine>(
        `${statusCte(values, access)}, lines AS (
           SELECT CASE WHEN $3::uuid IS NULL AND $4 = 'to-pay' THEN 'payers'
                       WHEN $3 IS NULL THEN 'everyone'
                       WHEN s.requester_id = $3 AND ab.user_id = $3 THEN 'self'
                       WHEN s.requester_id = $3 THEN 'incoming' ELSE 'outgoing' END AS kind,
                  CASE WHEN s.requester_id = $3 OR ($3 IS NULL AND $4 = 'to-pay') THEN ab.user_id ELSE s.requester_id END AS person,
                  CASE WHEN s.status = 'paid' THEN ab.paid_minor ELSE ab.remaining_minor END AS amount
           FROM s JOIN allocation_balances ab ON ab.request_id = s.request_id
           WHERE s.status = $2 ${dates}
             AND ($3 IS NULL OR ($4 <> 'to-pay' AND s.requester_id = $3)
                             OR ($4 <> 'requested' AND ab.user_id = $3))
         )
         SELECT kind, u.id, u.display_name AS name, SUM(amount)::text AS amount
         FROM lines JOIN users u ON u.id = person WHERE amount > 0
         GROUP BY kind, u.id ORDER BY kind, u.display_name, u.id`, values,
      )).rows;
    }

    const mineParams: unknown[] = [timezone, viewerId];
    const mineRow = await c.query<{ owed: string; open_count: number; overdue_count: number }>(
      `${statusCte(mineParams, access)}
       SELECT COALESCE(SUM(ab.remaining_minor), 0)::bigint AS owed,
              COUNT(*)::int AS open_count,
              (COUNT(*) FILTER (WHERE s.status = 'overdue'))::int AS overdue_count
         FROM s JOIN allocation_balances ab ON ab.request_id = s.request_id AND ab.user_id = $2
        WHERE s.status IN ('active', 'overdue') AND ab.remaining_minor > 0`,
      mineParams,
    );
    const m = mineRow.rows[0]!;
    const mine: MySummary = { owedMinor: m.owed, openCount: m.open_count, overdueCount: m.overdue_count };

    const params: unknown[] = [timezone, viewerId, tab, limit + 1];
    let keyset = "";
    if (cursor) {
      params.push(cursor.key, cursor.id);
      keyset =
        tab === "paid"
          ? `AND (s.created_at < $5::timestamptz OR (s.created_at = $5::timestamptz AND s.request_id > $6::uuid))`
          : tab === "cancelled"
            ? `AND (s.cancelled_at < $5::timestamptz OR (s.cancelled_at = $5::timestamptz AND s.request_id > $6::uuid))`
            : `AND (s.due_date, s.request_id) > ($5::date, $6::uuid)`;
    }
    const where = filterSql(filter, params);
    // Paid: newest posted first (the date the request was made), not completion time.
    // Cancelled: most recently cancelled first.
    const order =
      tab === "paid"
        ? `s.created_at DESC, s.request_id ASC`
        : tab === "cancelled"
          ? `s.cancelled_at DESC, s.request_id ASC`
          : `s.due_date ASC, s.request_id ASC`;

    const { rows } = await c.query<CardRow & { created_at_key: string }>(
      `${statusCte(params, access)} ${CARD_SELECT.replace("s.created_at,", "s.created_at, s.created_at::text AS created_at_key,")}
        WHERE s.status = $3 ${keyset} ${where} ORDER BY ${order} LIMIT $4`,
      params,
    );
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    const nextCursor =
      rows.length > limit && last
        ? encodeCursor({
            scope,
            key: tab === "paid" ? last.created_at_key : tab === "cancelled" ? last.cancelled_at_key! : last.due_date,
            id: last.id,
          })
        : null;

    return {
      group: toGroup(access),
      tab,
      cards: page.map((r) => toCard(r, access)),
      counts,
      mine,
      businessDate: today,
      timezone,
      nextCursor,
      filtered,
      balances,
    };
  });
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------
export async function getRequestDetail(viewerId: string, requestId: string, rawHistoryCursor: string | null = null): Promise<RequestDetail> {
  const { timezone } = getConfig();
  const historyCursor = decodeCursor(rawHistoryCursor, `history:${requestId}`, TIMESTAMP_KEY);
  const HISTORY_PAGE = 20;

  return withSnapshot(async (c) => {
    const access = await requireRequestGroup(c, viewerId, requestId);
    const today = await businessDate(c, timezone);
    const params: unknown[] = [timezone, viewerId, requestId];
    const { rows } = await c.query<CardRow>(`${statusCte(params, access)} ${CARD_SELECT} WHERE s.request_id = $3`, params);
    const row = rows[0];
    if (!row) throw new ApiError(404, "NOT_FOUND", "That request does not exist.");

    const parts = await c.query<{
      allocation_id: string;
      user_id: string;
      display_name: string;
      allocated_amount_minor: string;
      paid_minor: string;
      remaining_minor: string;
    }>(
      `SELECT ab.allocation_id, ab.user_id, u.display_name, ab.allocated_amount_minor, ab.paid_minor, ab.remaining_minor
         FROM allocation_balances ab JOIN users u ON u.id = ab.user_id
        WHERE ab.request_id = $1
        ORDER BY u.display_name, ab.user_id`,
      [requestId],
    );

    const hParams: unknown[] = [requestId, HISTORY_PAGE + 1];
    let hKeyset = "";
    if (historyCursor) {
      hParams.push(historyCursor.key, historyCursor.id);
      hKeyset = `AND (p.recorded_at, p.id) < ($3::timestamptz, $4::uuid)`;
    }
    const hist = await c.query<{ id: string; payer_name: string; recorder_name: string | null; amount_minor: string; recorded_at: Date; k: string }>(
      `SELECT p.id, u.display_name AS payer_name, rec.display_name AS recorder_name, p.amount_minor, p.recorded_at, p.recorded_at::text AS k
         FROM payments p
         JOIN request_allocations a ON a.id = p.allocation_id
         JOIN users u ON u.id = p.payer_user_id
         LEFT JOIN users rec ON rec.id = p.recorded_by AND p.recorded_by <> p.payer_user_id
        WHERE a.request_id = $1 ${hKeyset}
        ORDER BY p.recorded_at DESC, p.id DESC
        LIMIT $2`,
      hParams,
    );
    const page = hist.rows.slice(0, HISTORY_PAGE);
    const last = page[page.length - 1];

    const participants: Participant[] = parts.rows.map((p) => ({
      allocationId: p.allocation_id,
      userId: p.user_id,
      displayName: p.display_name,
      allocatedMinor: p.allocated_amount_minor,
      paidMinor: p.paid_minor,
      remainingMinor: p.remaining_minor,
      isMe: p.user_id === viewerId,
    }));
    const history: PaymentEntry[] = page.map((h) => ({
      id: h.id,
      payerName: h.payer_name,
      recordedByName: h.recorder_name,
      amountMinor: h.amount_minor,
      recordedAt: h.recorded_at.toISOString(),
    }));

    return {
      ...toCard(row, access),
      group: toGroup(access),
      description: row.description,
      splitMode: row.split_mode,
      revision: row.revision,
      requesterId: row.requester_id,
      canCancel: access.state === "active" && row.created_by === viewerId && (row.status === "active" || row.status === "overdue"),
      businessDate: today,
      participants,
      history,
      historyNextCursor:
        hist.rows.length > HISTORY_PAGE && last ? encodeCursor({ scope: `history:${requestId}`, key: last.k, id: last.id }) : null,
    };
  });
}

// ---------------------------------------------------------------------------
// Cancel: only the creator, only while Active or Overdue. Appends one immutable
// cancellation row; recorded payments stay. Locks the request row first, like payments
// do, so a cancel and a payment on the same request serialize.
// ---------------------------------------------------------------------------
export async function cancelRequest(viewerId: string, requestId: string): Promise<{ replayed: boolean }> {
  return withTransaction(async (c) => {
    await requireRequestGroup(c, viewerId, requestId, true);
    const req = await c.query<{ created_by: string }>(`SELECT created_by FROM pay_requests WHERE id = $1 FOR UPDATE`, [requestId]);
    const row = req.rows[0];
    if (!row) throw new ApiError(404, "NOT_FOUND", "That request does not exist.");
    if (row.created_by !== viewerId) {
      throw new ApiError(403, "NOT_YOUR_REQUEST", "Only the person who posted this request can cancel it.");
    }
    const already = await c.query(`SELECT 1 FROM request_cancellations WHERE request_id = $1`, [requestId]);
    if (already.rowCount) return { replayed: true }; // cancelling twice is harmless
    const settled = await c.query<{ all_settled: boolean }>(`SELECT all_settled FROM request_balances WHERE request_id = $1`, [requestId]);
    if (settled.rows[0]?.all_settled) {
      throw new ApiError(409, "ALREADY_PAID", "This request is already fully paid, so it can't be cancelled.");
    }
    await c.query(`INSERT INTO request_cancellations (request_id, cancelled_by) VALUES ($1, $2)`, [requestId, viewerId]);
    return { replayed: false };
  });
}

// ---------------------------------------------------------------------------
// POST PAY eligibility: one member's outstanding shares on the group's Active/Overdue requests.
// The owner is the viewer, or another current member they are paying for. An explicit
// allocation is always included, even past the page limit.
// Overdue sort before Active automatically: their due dates are all earlier.
// ---------------------------------------------------------------------------
export async function listPayable(
  viewerId: string,
  groupId: string,
  ownerId: string,
  rawCursor: string | null,
  limit: number,
  allocationId: string | null = null,
): Promise<PayableList> {
  const { timezone } = getConfig();
  const scope = `payable:${groupId}:${ownerId}`;
  return withSnapshot(async (c) => {
    const access = await requireGroup(c, viewerId, groupId);
    assertWritable(access);
    const cursor = decodeCursor(rawCursor, scope, DATE_KEY);
    const owner = await c.query<{ display_name: string }>(
      `SELECT u.display_name FROM users u JOIN group_members m ON m.user_id = u.id
        WHERE m.group_id = $1 AND u.id = $2 AND m.left_at IS NULL`,
      [groupId, ownerId],
    );
    if (!owner.rows[0]) throw new ApiError(404, "NOT_FOUND", "That person isn't in this group.");
    const today = await businessDate(c, timezone);
    const params: unknown[] = [timezone, ownerId, limit + 1];
    let keyset = "";
    if (cursor) {
      params.push(cursor.key, cursor.id);
      keyset = `AND (s.due_date, s.request_id) > ($4::date, $5::uuid)`;
    }
    const { rows } = await c.query<CardRow>(
      `${statusCte(params, access)} ${CARD_SELECT}
        WHERE s.status IN ('active', 'overdue') AND my.remaining_minor > 0 ${keyset}
        ORDER BY s.due_date ASC, s.request_id ASC
        LIMIT $3`,
      params,
    );
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    if (allocationId && !cursor && !page.some((r) => r.my_allocation_id === allocationId)) {
      const pin: unknown[] = [timezone, ownerId, allocationId];
      const pinned = await c.query<CardRow>(
        `${statusCte(pin, access)} ${CARD_SELECT}
          WHERE s.status IN ('active', 'overdue') AND my.remaining_minor > 0 AND my.allocation_id = $3`,
        pin,
      );
      page.push(...pinned.rows);
    }
    // Independent of cursor/limit so the POST PAY "total you owe" covers every open share.
    const owedParams: unknown[] = [timezone, ownerId];
    const owed = await c.query<{ owed: string; n: number }>(
      `${statusCte(owedParams, access)}
       SELECT COALESCE(SUM(my.remaining_minor), 0)::bigint::text AS owed, COUNT(*)::int AS n
         FROM s JOIN allocation_balances my ON my.request_id = s.request_id AND my.user_id = $2
        WHERE s.status IN ('active', 'overdue') AND my.remaining_minor > 0`,
      owedParams,
    );
    return {
      group: toGroup(access),
      owner: { id: ownerId, displayName: owner.rows[0].display_name },
      cards: page.map((r) => toCard(r, access)),
      businessDate: today,
      timezone,
      nextCursor: rows.length > limit && last ? encodeCursor({ scope, key: last.due_date, id: last.id }) : null,
      totalOwedMinor: owed.rows[0]!.owed,
      openShareCount: owed.rows[0]!.n,
    };
  });
}

// ---------------------------------------------------------------------------
// Create (ARCHITECTURE.md §9.1): atomic, idempotent, participants locked in ID order.
// ---------------------------------------------------------------------------
function canonicalPayload(input: CreateRequestInput, requesterId?: string): Buffer {
  const participants =
    input.splitMode === "even"
      ? sortUserIds(input.participantIds)
      : [...input.allocations]
          .map((a) => ({ userId: a.userId.toLowerCase(), amountMinor: a.amountMinor }))
          .sort((a, b) => (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0));
  return sha256(
    JSON.stringify({
      payName: input.payName,
      description: input.description,
      dueDate: input.dueDate,
      totalAmountMinor: input.totalAmountMinor,
      splitMode: input.splitMode,
      participants,
      requesterId, // undefined is omitted, preserving legacy retry hashes
    }),
  );
}

function computeAllocations(input: CreateRequestInput): Allocation[] {
  const total = BigInt(input.totalAmountMinor);
  if (input.splitMode === "even") {
    const ids = sortUserIds(input.participantIds);
    if (new Set(ids).size !== ids.length) {
      throw new ApiError(422, "DUPLICATE_PARTICIPANT", "Each person can only be added once.", { participantIds: "Remove duplicates." });
    }
    const res = evenSplit(total, ids);
    if (!res.ok) throw new ApiError(422, "SPLIT_TOO_SMALL", res.error, { totalAmountMinor: res.error });
    return res.allocations;
  }
  const res = checkCustomSplit(
    total,
    input.allocations.map((a) => ({ userId: a.userId, amountMinor: BigInt(a.amountMinor) })),
  );
  if (!res.ok) throw new ApiError(422, "ALLOCATION_MISMATCH", res.error, { allocations: res.error });
  return res.allocations;
}

async function findByCreationKey(c: pg.PoolClient | pg.Pool, creatorId: string, key: string) {
  const { rows } = await c.query<{ id: string; group_id: string; creation_payload_hash: Buffer }>(
    `SELECT id, group_id, creation_payload_hash FROM pay_requests WHERE created_by = $1 AND creation_key = $2`,
    [creatorId, key],
  );
  return rows[0] ?? null;
}

function replayOrConflict(existing: { id: string; group_id: string; creation_payload_hash: Buffer }, groupId: string, hash: Buffer) {
  if (existing.group_id === groupId && safeEqual(existing.creation_payload_hash, hash)) return { id: existing.id, replayed: true };
  throw new ApiError(
    409,
    "IDEMPOTENCY_KEY_REUSED",
    "This submission key was already used for a different request. Start a new request to continue.",
  );
}

async function validateMembers(c: pg.PoolClient, groupId: string, ids: string[], requesterId?: string, previousRequester?: string) {
  if (requesterId && requesterId !== previousRequester && process.env.ENABLE_DELEGATED_REQUESTS !== "true") {
    throw new ApiError(403, "DELEGATION_DISABLED", "Requesting for another person is currently disabled.");
  }
  // Lock participants in deterministic order; a concurrent deactivation must wait for us.
  const users = await c.query<{ id: string; is_active: boolean }>(
    `SELECT u.id, u.is_active AND EXISTS (
              SELECT 1 FROM group_members m WHERE m.group_id = $2 AND m.user_id = u.id AND m.left_at IS NULL) AS is_active
       FROM users u WHERE u.id = ANY($1::uuid[]) ORDER BY u.id FOR SHARE OF u`,
    [requesterId ? [...ids, requesterId] : ids, groupId],
  );
  const active = new Set(users.rows.filter((u) => u.is_active).map((u) => u.id));
  if (requesterId && !active.has(requesterId)) {
    throw new ApiError(422, "INVALID_REQUESTER", "Choose an active member of this group to receive payment.");
  }
  const missing = ids.filter((id) => !active.has(id));
  if (missing.length > 0) {
    throw new ApiError(422, "INVALID_PARTICIPANT", "Someone you chose can no longer be added. Refresh the list and choose again.", {
      participantIds: "Choose active members of this group only.",
    });
  }
}

export async function createRequest(creatorId: string, groupId: string, input: CreateRequestInput, key: string) {
  const { currency } = getConfig();
  const recipient = input.requesterId?.toLowerCase();
  const requesterId = recipient === creatorId ? undefined : recipient;
  const hash = canonicalPayload(input, requesterId);
  const allocations = computeAllocations(input);

  try {
    return await withTransaction(async (c) => {
      await requireWritableGroup(c, creatorId, groupId);
      const existing = await findByCreationKey(c, creatorId, key);
      if (existing) return replayOrConflict(existing, groupId, hash);

      const ids = allocations.map((a) => a.userId);
      await validateMembers(c, groupId, ids, requesterId);

      const req = await c.query<{ id: string }>(
        `INSERT INTO pay_requests (created_by, pay_name, description, due_date, total_amount_minor, currency, split_mode, creation_key, creation_payload_hash, requester_id, group_id, created_at)
         VALUES ($1, $2, $3, $4::date, $5::bigint, $6, $7, $8, $9, $10, $11, clock_timestamp())
         RETURNING id`,
        [creatorId, input.payName, input.description, input.dueDate, input.totalAmountMinor, currency, input.splitMode, key, hash, requesterId ?? null, groupId],
      );
      const requestId = req.rows[0]!.id;
      await c.query(
        `INSERT INTO request_allocations (request_id, user_id, allocated_amount_minor)
         SELECT $1, u, a FROM unnest($2::uuid[], $3::bigint[]) AS t(u, a)`,
        [requestId, ids, allocations.map((a) => a.amountMinor.toString())],
      );
      return { id: requestId, replayed: false };
    });
  } catch (err) {
    if (isUniqueViolation(err, "pay_requests_creation_key_unique")) {
      // A concurrent duplicate won. Read the committed winner in a fresh transaction.
      const winner = await withTransaction((c) => findByCreationKey(c, creatorId, key));
      if (winner) return replayOrConflict(winner, groupId, hash);
    }
    throw err;
  }
}

// Serialize with cancellation and both payment paths before reading the latest version.
export async function editRequest(viewerId: string, id: string, input: EditRequestInput) {
  return withTransaction(async (c) => {
    const access = await requireRequestGroup(c, viewerId, id, true);
    const lock = await c.query(`SELECT created_by FROM pay_requests WHERE id = $1 FOR UPDATE`, [id]);
    if (!lock.rowCount) throw new ApiError(404, "NOT_FOUND", "That request does not exist.");
    if (lock.rows[0].created_by !== viewerId) {
      throw new ApiError(403, "NOT_YOUR_REQUEST", "Only the person who posted this request can edit it.");
    }
    const { rows } = await c.query<{
      revision: number; allocation_version: number; paid_minor: string; requester_id: string;
      all_settled: boolean; cancelled_at: Date | null; total_amount_minor: string;
      due_date: string; split_mode: "even" | "custom";
    }>(`SELECT *, effective_requester_id AS requester_id FROM request_balances WHERE request_id = $1`, [id]);
    const bill = rows[0]!;
    if (bill.all_settled || bill.cancelled_at) {
      throw new ApiError(409, "REQUEST_CLOSED", "Paid and cancelled requests cannot be edited.");
    }
    if (bill.revision !== input.revision || bill.paid_minor !== input.paidMinor) {
      throw new ApiError(409, "STALE_REQUEST", "The request or its payments changed. Copy your changes and reopen Edit to review the latest details.");
    }
    const changes = input.changes;
    const full = "splitMode" in changes ? changes : null;
    const revision = bill.revision + 1;
    const recipient = full ? full.requesterId?.toLowerCase() ?? viewerId : bill.requester_id;
    if (full && bill.paid_minor !== "0") {
      throw new ApiError(409, "PAYMENTS_EXIST", "Only the name and description can change after a payment.");
    }
    const shares = full && computeAllocations(full);
    const ids = shares?.map(a => a.userId) ?? [];
    if (shares) await validateMembers(c, access.id, ids, recipient === viewerId ? undefined : recipient, bill.requester_id);
    await c.query(
      `INSERT INTO request_revisions (request_id, revision, edited_by, pay_name, description,
         requester_id, due_date, total_amount_minor, split_mode, allocation_version)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, revision, viewerId, changes.payName, changes.description, recipient, full?.dueDate ?? bill.due_date,
       full?.totalAmountMinor ?? bill.total_amount_minor, full?.splitMode ?? bill.split_mode,
       full ? revision : bill.allocation_version],
    );
    if (shares) {
      await c.query(
        `INSERT INTO request_allocations (request_id, user_id, allocated_amount_minor, allocation_version)
         SELECT $1, u, a, $4 FROM unnest($2::uuid[], $3::bigint[]) AS t(u, a)`,
        [id, ids, shares.map(a => a.amountMinor.toString()), revision],
      );
    }
  });
}
