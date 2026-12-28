// Runs the real services against the separate PostgreSQL test database (TEST_DATABASE_URL).
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { migrate } from "../scripts/migrate";
import { getPool, query } from "@/server/db";
import { encodeCursor } from "@/server/cursor";
import { ApiError } from "@/server/http";
import { cancelRequest, createRequest, editRequest, getRequestDetail, listPayable, listRequests } from "@/server/services/requests";
import { recordPayment, recordPaymentBatch } from "@/server/services/payments";
import { createSession, findLiveSession, revokeAllSessions } from "@/server/auth/sessions-db";
import { clientIp } from "@/server/rate-limit";
import { login } from "@/server/services/auth";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { createRequestSchema, type CreateRequestInput } from "@/server/validation";

const TEST_URL = process.env.TEST_DATABASE_URL;
const ready = !!TEST_URL && process.env.DATABASE_URL === TEST_URL && new URL(TEST_URL).pathname.endsWith("_test");

let A: string, B: string, C: string, Gone: string;
let today: string;

const shift = (days: number) => {
  const [y, m, d] = today.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
};

async function addUser(name: string, active = true) {
  const { rows } = await query<{ id: string }>(
    `INSERT INTO users (login_name, display_name, password_hash, must_change_password, is_active)
     VALUES ($1, $2, 'not-a-real-hash', false, $3) RETURNING id`,
    [name.toLowerCase() + "-" + randomUUID().slice(0, 6), name, active],
  );
  return rows[0]!.id;
}

const input = (over: Partial<Record<string, unknown>> = {}): CreateRequestInput => {
  const body: Record<string, unknown> = {
    payName: "Shared dinner",
    description: "Dinner split among three participants",
    dueDate: shift(7),
    totalAmountMinor: "10000",
    splitMode: "even",
    participantIds: [A, B, C],
    ...over,
  };
  for (const k of Object.keys(body)) if (body[k] === undefined) delete body[k];
  return createRequestSchema.parse(body);
};

async function allocationOf(requestId: string, userId: string) {
  const { rows } = await query<{ id: string; allocated_amount_minor: string }>(
    `SELECT id, allocated_amount_minor FROM request_allocations WHERE request_id = $1 AND user_id = $2`,
    [requestId, userId],
  );
  return rows[0]!;
}

async function expectApiError(p: Promise<unknown>, status: number, code: string) {
  await expect(p).rejects.toSatisfy((e: unknown) => e instanceof ApiError && e.status === status && e.code === code);
}

describe.skipIf(!ready)("services against PostgreSQL", () => {
  beforeAll(async () => {
    const admin = new pg.Client({ connectionString: TEST_URL });
    await admin.connect();
    await admin.query(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
    await admin.end();
    await migrate(TEST_URL!, () => {});
    today = (await query<{ d: string }>(`SELECT to_char((CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Manila')::date, 'YYYY-MM-DD') AS d`)).rows[0]!.d;
  });

  beforeEach(async () => {
    await query(`TRUNCATE payments, request_allocations, pay_requests, sessions, rate_limit_buckets, users CASCADE`);
    [A, B, C] = [await addUser("Ana"), await addUser("Ben"), await addUser("Cai")];
    Gone = await addUser("Gone", false);
  });

  afterAll(async () => {
    await getPool().end();
  });

  describe("delegation and directional balances", () => {
    beforeEach(() => { vi.stubEnv("ENABLE_DELEGATED_REQUESTS", "true"); });
    afterEach(() => { vi.unstubAllEnvs(); });

    it("separates recipient, submitter and payer, including retries and rollback", async () => {
      const key = randomUUID();
      const body = input({ requesterId: B, participantIds: [C] });
      const { id } = await createRequest(A, body, key);
      expect(await getRequestDetail(A, id)).toMatchObject({ creatorName: "Ana", requesterName: "Ben", delegated: true, canCancel: true });
      expect((await listPayable(C, null, 20)).cards[0]).toMatchObject({ requesterName: "Ben" });
      await expectApiError(cancelRequest(B, id), 403, "NOT_YOUR_REQUEST");
      await expectApiError(createRequest(A, input({ requesterId: Gone }), randomUUID()), 422, "INVALID_REQUESTER");
      await expectApiError(createRequest(A, input({ requesterId: C, participantIds: [C] }), key), 409, "IDEMPOTENCY_KEY_REUSED");
      vi.stubEnv("ENABLE_DELEGATED_REQUESTS", "false");
      await expectApiError(createRequest(A, body, randomUUID()), 403, "DELEGATION_DISABLED");
      expect(await createRequest(A, body, key)).toEqual({ id, replayed: true });
      const f = { from: shift(7), to: shift(7), direction: "requested" as const, userId: B };
      expect((await listRequests(C, "active", null, 20, f)).balances).toEqual([{ kind: "incoming", id: C, name: "Cai", amount: "10000" }]);
      expect((await listRequests(C, "active", null, 20, { ...f, userId: A })).counts.active).toBe(0);
      const legacyKey = randomUUID();
      const own = await createRequest(A, input(), legacyKey);
      expect(await createRequest(A, input({ requesterId: A }), legacyKey)).toEqual({ id: own.id, replayed: true });
      expect(await getRequestDetail(C, own.id)).toMatchObject({ requesterName: "Ana", delegated: false });
    });

    it("sums outstanding shares across pages without duplicating bills or self-shares", async () => {
      const { id } = await createRequest(B, input({ participantIds: [A, C] }), randomUUID());
      await recordPayment(A, (await allocationOf(id, A)).id, "1000", randomUUID());
      await createRequest(C, input({ participantIds: [A] }), randomUUID());
      await createRequest(A, input({ participantIds: [A, B] }), randomUUID());
      const f = { from: shift(7), to: shift(7), userId: A };
      const page = await listRequests(B, "active", null, 1, f);
      expect(page.counts.active).toBe(3);
      expect(page.balances).toMatchObject([
        { kind: "incoming", id: B, amount: "5000" },
        { kind: "outgoing", id: B, amount: "4000" },
        { kind: "outgoing", id: C, amount: "10000" },
        { kind: "self", id: A, amount: "5000" },
      ]);
      const pay = { ...f, direction: "to-pay" as const };
      await expectApiError(listRequests(B, "active", page.nextCursor, 1, pay), 400, "INVALID_CURSOR");
      expect((await listRequests(B, "active", null, 1, pay)).balances).toEqual(page.balances.slice(1));
      await cancelRequest(B, id);
      expect((await listRequests(B, "cancelled", null, 1, pay)).balances).toEqual([page.balances[1]]);
    });

    it("groups Everyone by requester or payer without changing the cards or total", async () => {
      const { id } = await createRequest(B, input({ participantIds: [A, C] }), randomUUID());
      await recordPayment(A, (await allocationOf(id, A)).id, "1000", randomUUID());
      await createRequest(C, input({ participantIds: [A] }), randomUUID());
      const f = { from: null, to: null, userId: null };
      const requested = await listRequests(A, "active", null, 1, { ...f, direction: "requested" });
      const pay = await listRequests(A, "active", null, 1, { ...f, direction: "to-pay" });
      expect(requested).toMatchObject({ filtered: true, counts: { active: 2 } });
      expect(pay).toMatchObject({ filtered: true, counts: { active: 2 } });
      expect(requested.balances).toMatchObject([
        { kind: "everyone", id: B, amount: "9000" },
        { kind: "everyone", id: C, amount: "10000" },
      ]);
      expect(pay.balances).toMatchObject([
        { kind: "payers", id: A, amount: "14000" },
        { kind: "payers", id: C, amount: "5000" },
      ]);
      await expectApiError(listRequests(A, "active", requested.nextCursor, 1, { ...f, direction: "to-pay" }), 400, "INVALID_CURSOR");
    });

    it("distinguishes overdue and settled shares and groups date-only totals by recipient", async () => {
      const { id } = await createRequest(C, input({ dueDate: shift(-1), participantIds: [A] }), randomUUID());
      const f = { from: shift(-1), to: shift(-1), userId: null };
      expect((await listRequests(A, "overdue", null, 1, f)).balances).toMatchObject([{ kind: "everyone", id: C, amount: "10000" }]);
      await recordPayment(A, (await allocationOf(id, A)).id, "10000", randomUUID());
      expect((await listRequests(A, "paid", null, 1, { ...f, userId: A, direction: "to-pay" })).balances)
        .toMatchObject([{ kind: "outgoing", id: C, amount: "10000" }]);
      expect((await listRequests(A, "paid", null, 1, { ...f, from: null, to: shift(-2) })).balances).toEqual([]);
    });
  });

  describe("request revisions", () => {
    afterEach(() => { vi.unstubAllEnvs(); });
    const text = { payName: "Corrected", description: "Updated note" };
    const edit = (changes: CreateRequestInput | typeof text, revision = 0, paidMinor = "0") =>
      ({ revision, paidMinor, changes });

    it("keeps the link and posting date, replacing only the current shares and requester", async () => {
      vi.stubEnv("ENABLE_DELEGATED_REQUESTS", "true");
      const { id } = await createRequest(A, input({ requesterId: B }), randomUUID());
      const original = await getRequestDetail(B, id);
      const old = original.myShare!.allocationId;
      const update = edit(input({ ...text, requesterId: C, dueDate: shift(-1), splitMode: "custom",
        participantIds: undefined, totalAmountMinor: "900", allocations: [{ userId: A, amountMinor: "900" }] }));
      await expectApiError(editRequest(B, id, update), 403, "NOT_YOUR_REQUEST");
      await editRequest(A, id, update);
      const current = await getRequestDetail(A, id);
      expect(current).toMatchObject({ ...text, id, revision: 1, createdAt: original.createdAt, requesterId: C,
        creatorName: "Ana", status: "overdue", totalMinor: "900", participantCount: 1, splitMode: "custom" });
      expect((await listPayable(B, null, 20)).cards).toEqual([]);
      const board = await listRequests(A, "overdue", null, 20, { from: shift(-1), to: shift(-1), userId: null });
      expect(board.counts).toMatchObject({ active: 0, overdue: 1 });
      expect(board.balances).toMatchObject([{ id: C, amount: "900" }]);
      expect(board.mine.owedMinor).toBe("900");
      await expectApiError(recordPayment(B, old, "1", randomUUID()), 409, "STALE_SHARE");
      await expectApiError(recordPaymentBatch(B, [{ allocationId: old, amountMinor: "1" }], randomUUID()), 409, "STALE_SHARE");
      await expect(query(`DELETE FROM request_revisions`)).rejects.toThrow(/immutable/);
      await editRequest(A, id, edit(text, 1));
      await recordPayment(A, current.myShare!.allocationId, "900", randomUUID());
      await expectApiError(editRequest(A, id, edit(text, 2, "900")), 409, "REQUEST_CLOSED");
    });

    it("allows only text after a payment, preserves history, and rejects stale or cancelled edits", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const share = (await allocationOf(id, B)).id;
      await recordPayment(B, share, "200", randomUUID());
      await expectApiError(editRequest(A, id, edit(text)), 409, "STALE_REQUEST");
      await expectApiError(editRequest(A, id, edit(input(), 0, "200")), 409, "PAYMENTS_EXIST");
      await editRequest(A, id, edit(text, 0, "200"));
      expect(await getRequestDetail(B, id)).toMatchObject({ ...text, myShare: { allocationId: share },
        paidMinor: "200", remainingMinor: "9800", history: [{ amountMinor: "200" }] });
      await cancelRequest(A, id);
      await expectApiError(editRequest(A, id, edit(text, 1, "200")), 409, "REQUEST_CLOSED");
    });

    it("serializes two saves and serializes a financial edit against a payment", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const saves = await Promise.allSettled([editRequest(A, id, edit(text)), editRequest(A, id, edit(text))]);
      expect(saves.filter(s => s.status === "fulfilled")).toHaveLength(1);
      expect(saves.find(s => s.status === "rejected")).toMatchObject({ reason: { code: "STALE_REQUEST" } });
      const share = (await allocationOf(id, B)).id;
      const race = await Promise.allSettled([
        editRequest(A, id, edit(input({ totalAmountMinor: "1200" }), 1)), recordPayment(B, share, "100", randomUUID()),
      ]);
      expect(race.filter(s => s.status === "fulfilled")).toHaveLength(1);
      const detail = await getRequestDetail(A, id);
      expect(detail).toMatchObject(race[0].status === "fulfilled"
        ? { totalMinor: "1200", paidMinor: "0" } : { totalMinor: "10000", paidMinor: "100" });
    });
  });

  it("finds January dues posted in December for Everyone and a member in either role", async () => {
    const dates = ["2026-12-31", "2027-01-01", "2027-01-15", "2027-01-31", "2027-02-01"];
    for (const [i, due] of dates.entries()) {
      await query(`WITH bill AS (
        INSERT INTO pay_requests (created_by, pay_name, due_date, total_amount_minor, currency, split_mode,
          creation_key, creation_payload_hash, created_at)
        VALUES ($1, $2, $3, 100, 'PHP', 'even', gen_random_uuid(), 'test', $4) RETURNING id
      ) INSERT INTO request_allocations (request_id, user_id, allocated_amount_minor) SELECT id, $5, 100 FROM bill`,
        [i === 1 ? A : B, due, due, i === 4 ? "2027-01-12 00:00Z" : "2026-12-20 00:00Z", i === 1 ? C : A]);
    }
    for (const userId of [null, A]) {
      const f = { from: "2027-01-01", to: "2027-01-31", direction: "all" as const, userId };
      const oldCursor = encodeCursor({ scope: `tab:active:${f.from}:${f.to}:${userId ?? ""}`, key: f.from, id: randomUUID() });
      await expectApiError(listRequests(C, "active", oldCursor, 1, f), 400, "INVALID_CURSOR");
      // These fixed dates move from active to overdue as the calendar advances.
      for (const tab of ["active", "overdue"] as const) {
        const expected = dates.slice(1, 4).filter(d => (d < today) === (tab === "overdue"));
        const first = await listRequests(C, tab, null, 1, f);
        expect(first.counts[tab]).toBe(expected.length);
        expect(first.balances.reduce((sum, line) => sum + Number(line.amount), 0)).toBe(expected.length * 100);
        const names = first.cards.map(c => c.payName);
        let cursor = first.nextCursor;
        while (cursor) {
          const next = await listRequests(C, tab, cursor, 1, f);
          names.push(...next.cards.map(c => c.payName));
          cursor = next.nextCursor;
        }
        expect(names).toEqual(expected);
      }
    }
  });

  describe("creating requests", () => {
    it("splits 100.00 three ways as 33.34 + 33.33 + 33.33 and stores exact allocations", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const d = await getRequestDetail(A, id);
      const amounts = d.participants.map((p) => BigInt(p.allocatedMinor)).sort((x, y) => (x > y ? -1 : 1));
      expect(amounts).toEqual([3334n, 3333n, 3333n]);
      expect(d.status).toBe("active");
      expect(d.remainingMinor).toBe("10000");
    });

    it("is idempotent per key and rejects key reuse with different input", async () => {
      const key = randomUUID();
      const first = await createRequest(A, input(), key);
      const again = await createRequest(A, input(), key);
      expect(again).toEqual({ id: first.id, replayed: true });
      await expectApiError(createRequest(A, input({ totalAmountMinor: "20000" }), key), 409, "IDEMPOTENCY_KEY_REUSED");
      const { rows } = await query(`SELECT count(*)::int AS n FROM pay_requests`);
      expect(rows[0]!.n).toBe(1);
    });

    it("creates exactly one request when the same submission races", async () => {
      const key = randomUUID();
      const results = await Promise.all([createRequest(A, input(), key), createRequest(A, input(), key), createRequest(A, input(), key)]);
      expect(new Set(results.map((r) => r.id)).size).toBe(1);
      const { rows } = await query(`SELECT count(*)::int AS n FROM pay_requests`);
      expect(rows[0]!.n).toBe(1);
    });

    it("rolls back entirely when a participant is inactive", async () => {
      await expectApiError(createRequest(A, input({ participantIds: [A, Gone] }), randomUUID()), 422, "INVALID_PARTICIPANT");
      const { rows } = await query(`SELECT (SELECT count(*) FROM pay_requests)::int AS r, (SELECT count(*) FROM request_allocations)::int AS a`);
      expect(rows[0]).toEqual({ r: 0, a: 0 });
    });

    it("requires custom shares to sum exactly and rejects too-small even splits", async () => {
      const bad = input({
        splitMode: "custom",
        participantIds: undefined,
        allocations: [
          { userId: A, amountMinor: "5000" },
          { userId: B, amountMinor: "4999" },
        ],
      });
      await expectApiError(createRequest(A, bad, randomUUID()), 422, "ALLOCATION_MISMATCH");
      await expectApiError(createRequest(A, input({ totalAmountMinor: "2" }), randomUUID()), 422, "SPLIT_TOO_SMALL");
    });

    it("rejects mixed payload shapes at validation", () => {
      expect(() => input({ allocations: [{ userId: A, amountMinor: "10000" }] })).toThrow();
    });
  });

  describe("recording payments", () => {
    it("reduces only the caller's own share; overpayment and other people's shares are refused", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const bAlloc = await allocationOf(id, B);
      const res = await recordPayment(B, bAlloc.id, "1000", randomUUID());
      expect(res.allocation.remainingMinor).toBe(String(BigInt(bAlloc.allocated_amount_minor) - 1000n));
      expect(res.request.paidMinor).toBe("1000");
      await expectApiError(recordPayment(B, bAlloc.id, "999999", randomUUID()), 409, "AMOUNT_EXCEEDS_REMAINING");
      await expectApiError(recordPayment(A, bAlloc.id, "100", randomUUID()), 403, "NOT_YOUR_SHARE");
    });

    it("marks the request Paid only when every participant is settled", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      for (const u of [A, B]) {
        const a = await allocationOf(id, u);
        const r = await recordPayment(u, a.id, a.allocated_amount_minor, randomUUID());
        expect(r.request.status).toBe("active");
      }
      const c = await allocationOf(id, C);
      const last = await recordPayment(C, c.id, c.allocated_amount_minor, randomUUID());
      expect(last.request.status).toBe("paid");
      const d = await getRequestDetail(A, id);
      expect(d.settledAt).toBe(last.payment.recordedAt);
      expect(d.settledCount).toBe(3);
    });

    it("lets only one of two concurrent full payments through", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const a = await allocationOf(id, A);
      const results = await Promise.allSettled([
        recordPayment(A, a.id, a.allocated_amount_minor, randomUUID()),
        recordPayment(A, a.id, a.allocated_amount_minor, randomUUID()),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect((rejected.reason as ApiError).code).toBe("ALREADY_SETTLED");
      const { rows } = await query(`SELECT COALESCE(SUM(amount_minor),0)::text AS s FROM payments WHERE allocation_id = $1`, [a.id]);
      expect(rows[0]!.s).toBe(a.allocated_amount_minor);
    });

    it("produces Paid with correct totals when different people finish at the same time", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const allocs = await Promise.all([A, B, C].map((u) => allocationOf(id, u)));
      const res = await Promise.all([A, B, C].map((u, i) => recordPayment(u, allocs[i]!.id, allocs[i]!.allocated_amount_minor, randomUUID())));
      expect(res.filter((r) => r.request.status === "paid")).toHaveLength(1);
      const d = await getRequestDetail(A, id);
      expect(d).toMatchObject({ status: "paid", paidMinor: "10000", remainingMinor: "0" });
    });

    it("replays a retried submission, even after the share is settled, and never double-counts", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const a = await allocationOf(id, A);
      const key = randomUUID();
      const [one, two] = await Promise.all([
        recordPayment(A, a.id, a.allocated_amount_minor, key),
        recordPayment(A, a.id, a.allocated_amount_minor, key),
      ]);
      expect(one.payment.id).toBe(two.payment.id);
      const three = await recordPayment(A, a.id, a.allocated_amount_minor, key);
      expect(three).toMatchObject({ replayed: true, payment: { id: one.payment.id } });
      await expectApiError(recordPayment(A, a.id, "1", key), 409, "IDEMPOTENCY_KEY_REUSED");
      const { rows } = await query(`SELECT count(*)::int AS n FROM payments`);
      expect(rows[0]!.n).toBe(1);
    });

    it("keeps overdue requests payable", async () => {
      const { id } = await createRequest(A, input({ dueDate: shift(-3) }), randomUUID());
      const a = await allocationOf(id, A);
      const r = await recordPayment(A, a.id, "100", randomUUID());
      expect(r.request.status).toBe("overdue");
    });
  });

  describe("recording payment batches", () => {
    const paymentCount = async () => (await query<{ n: number }>(`SELECT count(*)::int AS n FROM payments`)).rows[0]!.n;

    async function threeOpenShares(payer: string) {
      const ids = [];
      for (const [i, name] of ["first", "second", "third"].entries()) {
        ids.push((await createRequest(B, input({ payName: name, dueDate: shift(i + 1) }), randomUUID())).id);
      }
      return Promise.all(ids.map((id) => allocationOf(id, payer)));
    }

    it("records payments across several requests atomically with fresh snapshots", async () => {
      const [x, y, z] = await threeOpenShares(A);
      const res = await recordPaymentBatch(
        A,
        [
          { allocationId: x!.id, amountMinor: x!.allocated_amount_minor },
          { allocationId: y!.id, amountMinor: "1000" },
          { allocationId: z!.id, amountMinor: "1" },
        ],
        randomUUID(),
      );
      expect(res.replayed).toBe(false);
      expect(res.totalMinor).toBe(String(BigInt(x!.allocated_amount_minor) + 1001n));
      expect(res.items.map((i) => i.allocation.allocationId)).toEqual([x!.id, y!.id, z!.id]);
      expect(res.items[0]!.allocation.remainingMinor).toBe("0");
      expect(res.items[1]!.allocation.remainingMinor).toBe(String(BigInt(y!.allocated_amount_minor) - 1000n));
      expect(new Set(res.items.map((i) => i.payment.recordedAt)).size).toBe(1);
      expect(await paymentCount()).toBe(3);
    });

    it("records nothing when any item exceeds its share, is settled, or belongs to someone else", async () => {
      const [x, y] = await threeOpenShares(A);
      const bShare = await allocationOf((await createRequest(A, input(), randomUUID())).id, B);

      await expect(
        recordPaymentBatch(
          A,
          [
            { allocationId: x!.id, amountMinor: "100" },
            { allocationId: y!.id, amountMinor: "999999" },
          ],
          randomUUID(),
        ),
      ).rejects.toSatisfy(
        (e: unknown) => e instanceof ApiError && e.code === "AMOUNT_EXCEEDS_REMAINING" && e.fields?.allocationId === y!.id,
      );
      await expectApiError(
        recordPaymentBatch(
          A,
          [
            { allocationId: x!.id, amountMinor: "100" },
            { allocationId: bShare.id, amountMinor: "100" },
          ],
          randomUUID(),
        ),
        403,
        "NOT_YOUR_SHARE",
      );
      await expectApiError(
        recordPaymentBatch(A, [{ allocationId: x!.id, amountMinor: "100" }, { allocationId: randomUUID(), amountMinor: "1" }], randomUUID()),
        404,
        "NOT_FOUND",
      );
      expect(await paymentCount()).toBe(0);

      await recordPayment(A, y!.id, y!.allocated_amount_minor, randomUUID());
      await expectApiError(
        recordPaymentBatch(
          A,
          [
            { allocationId: x!.id, amountMinor: "100" },
            { allocationId: y!.id, amountMinor: "1" },
          ],
          randomUUID(),
        ),
        409,
        "ALREADY_SETTLED",
      );
      expect(await paymentCount()).toBe(1);
    });

    it("replays identical retries, even concurrent ones and in a different item order", async () => {
      const [x, y] = await threeOpenShares(A);
      const items = [
        { allocationId: x!.id, amountMinor: x!.allocated_amount_minor },
        { allocationId: y!.id, amountMinor: y!.allocated_amount_minor },
      ];
      const key = randomUUID();
      const [one, two] = await Promise.all([recordPaymentBatch(A, items, key), recordPaymentBatch(A, items, key)]);
      expect(one.items.map((i) => i.payment.id).sort()).toEqual(two.items.map((i) => i.payment.id).sort());
      const three = await recordPaymentBatch(A, [...items].reverse(), key);
      expect(three.replayed).toBe(true);
      expect(three.items.map((i) => i.payment.id).sort()).toEqual(one.items.map((i) => i.payment.id).sort());
      expect(await paymentCount()).toBe(2);
    });

    it("rejects reusing a batch key for a different batch", async () => {
      const [x, y] = await threeOpenShares(A);
      const key = randomUUID();
      await recordPaymentBatch(A, [{ allocationId: x!.id, amountMinor: "100" }], key);
      await expectApiError(recordPaymentBatch(A, [{ allocationId: x!.id, amountMinor: "200" }], key), 409, "IDEMPOTENCY_KEY_REUSED");
      await expectApiError(
        recordPaymentBatch(
          A,
          [
            { allocationId: x!.id, amountMinor: "100" },
            { allocationId: y!.id, amountMinor: "100" },
          ],
          key,
        ),
        409,
        "IDEMPOTENCY_KEY_REUSED",
      );
      expect(await paymentCount()).toBe(1);
    });

    it("serializes overlapping concurrent batches without deadlock or overpayment", async () => {
      const [x, y, z] = await threeOpenShares(A);
      const results = await Promise.allSettled([
        recordPaymentBatch(
          A,
          [
            { allocationId: x!.id, amountMinor: "100" },
            { allocationId: y!.id, amountMinor: y!.allocated_amount_minor },
          ],
          randomUUID(),
        ),
        recordPaymentBatch(
          A,
          [
            { allocationId: z!.id, amountMinor: "100" },
            { allocationId: y!.id, amountMinor: y!.allocated_amount_minor },
          ],
          randomUUID(),
        ),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason as ApiError).code).toBe("ALREADY_SETTLED");
      expect(await paymentCount()).toBe(2);
    });

    it("reports the total owed across every payable share, beyond the page limit", async () => {
      const shares = await threeOpenShares(A);
      await recordPayment(A, shares[0]!.id, "100", randomUUID());
      await createRequest(B, input({ payName: "not mine", participantIds: [B, C] }), randomUUID());
      const expected = shares.reduce((s, a) => s + BigInt(a.allocated_amount_minor), 0n) - 100n;
      const page = await listPayable(A, null, 1);
      expect(page.cards).toHaveLength(1);
      expect(page.nextCursor).not.toBeNull();
      expect(page).toMatchObject({ totalOwedMinor: expected.toString(), openShareCount: 3 });
    });
  });

  describe("cancelling requests", () => {
    it("only the creator can cancel; payments made before stay in the history", async () => {
      const { id } = await createRequest(A, input({ payName: "oops" }), randomUUID());
      const b = await allocationOf(id, B);
      await recordPayment(B, b.id, "500", randomUUID());

      await expectApiError(cancelRequest(B, id), 403, "NOT_YOUR_REQUEST");
      expect((await getRequestDetail(B, id)).canCancel).toBe(false);
      expect((await getRequestDetail(A, id)).canCancel).toBe(true);

      expect(await cancelRequest(A, id)).toEqual({ replayed: false });
      expect(await cancelRequest(A, id)).toEqual({ replayed: true }); // harmless repeat

      const d = await getRequestDetail(B, id);
      expect(d).toMatchObject({ status: "cancelled", cancelledByName: "Ana", paidMinor: "500", canCancel: false });
      expect(d.cancelledAt).not.toBeNull();
      expect(d.history.map((h) => [h.payerName, h.amountMinor])).toEqual([["Ben", "500"]]);
    });

    it("blocks new payments on a cancelled request, single and batch, and in the database", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const other = (await createRequest(A, input({ payName: "other" }), randomUUID())).id;
      const b = await allocationOf(id, B);
      const bOther = await allocationOf(other, B);
      await cancelRequest(A, id);

      await expectApiError(recordPayment(B, b.id, "100", randomUUID()), 409, "REQUEST_CANCELLED");
      await expectApiError(
        recordPaymentBatch(B, [{ allocationId: bOther.id, amountMinor: "100" }, { allocationId: b.id, amountMinor: "100" }], randomUUID()),
        409,
        "REQUEST_CANCELLED",
      );
      expect((await getRequestDetail(A, other)).paidMinor).toBe("0"); // the whole batch was rejected
      await expect(
        query(`INSERT INTO payments (allocation_id, payer_user_id, amount_minor, idempotency_key, payload_hash) VALUES ($1, $2, 1, $3, '\\x00')`, [
          b.id,
          B,
          randomUUID(),
        ]),
      ).rejects.toThrow(/cancelled/);
    });

    it("a payment retry with the same key still replays after cancellation", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const b = await allocationOf(id, B);
      const key = randomUUID();
      const first = await recordPayment(B, b.id, "100", key);
      await cancelRequest(A, id);
      const again = await recordPayment(B, b.id, "100", key);
      expect(again).toMatchObject({ replayed: true, payment: { id: first.payment.id } });
      expect(again.request.status).toBe("cancelled");
    });

    it("can't cancel a fully paid request, and the database enforces creator and settlement", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      for (const u of [A, B, C]) {
        const a = await allocationOf(id, u);
        await recordPayment(u, a.id, a.allocated_amount_minor, randomUUID());
      }
      await expectApiError(cancelRequest(A, id), 409, "ALREADY_PAID");
      expect((await getRequestDetail(A, id)).canCancel).toBe(false);
      await expect(query(`INSERT INTO request_cancellations (request_id, cancelled_by) VALUES ($1, $2)`, [id, A])).rejects.toThrow(/fully paid/);

      const open = (await createRequest(A, input(), randomUUID())).id;
      await expect(query(`INSERT INTO request_cancellations (request_id, cancelled_by) VALUES ($1, $2)`, [open, B])).rejects.toThrow(/creator/);
      await cancelRequest(A, open);
      await expect(query(`DELETE FROM request_cancellations WHERE request_id = $1`, [open])).rejects.toThrow(/immutable/);
    });

    it("moves to the Cancelled tab, leaves POST PAY and the owed summary, and counts separately", async () => {
      const keep = (await createRequest(A, input({ payName: "keep" }), randomUUID())).id;
      const gone1 = (await createRequest(A, input({ payName: "gone1" }), randomUUID())).id;
      const gone2 = (await createRequest(A, input({ payName: "gone2" }), randomUUID())).id;
      await cancelRequest(A, gone1);
      await cancelRequest(A, gone2);

      const active = await listRequests(B, "active", null, 20);
      expect(active.cards.map((c) => c.id)).toEqual([keep]);
      expect(active.counts).toEqual({ active: 1, overdue: 0, paid: 0, cancelled: 2 });
      expect(active.mine.openCount).toBe(1);

      const cancelled = await listRequests(B, "cancelled", null, 1);
      const next = await listRequests(B, "cancelled", cancelled.nextCursor, 1);
      expect([...cancelled.cards, ...next.cards].map((c) => c.payName)).toEqual(["gone2", "gone1"]); // newest cancellation first
      expect(next.nextCursor).toBeNull();

      expect((await listPayable(B, null, 20)).cards.map((c) => c.id)).toEqual([keep]);
    });
  });

  describe("tabs, ordering, and POST PAY eligibility", () => {
    it("classifies by business date: today and tomorrow Active, yesterday Overdue, settled Paid", async () => {
      const mk = async (name: string, due: string) => (await createRequest(A, input({ payName: name, dueDate: due }), randomUUID())).id;
      await mk("today", shift(0));
      await mk("tomorrow", shift(1));
      await mk("yesterday", shift(-1));
      await mk("old", shift(-10));
      const paidId = await mk("paid-overdue", shift(-20));
      for (const u of [A, B, C]) {
        const a = await allocationOf(paidId, u);
        await recordPayment(u, a.id, a.allocated_amount_minor, randomUUID());
      }

      const active = await listRequests(A, "active", null, 20);
      expect(active.cards.map((c) => c.payName)).toEqual(["today", "tomorrow"]);
      expect(active.counts).toEqual({ active: 2, overdue: 2, paid: 1, cancelled: 0 });
      expect(active.businessDate).toBe(today);

      const overdue = await listRequests(A, "overdue", null, 20);
      expect(overdue.cards.map((c) => c.payName)).toEqual(["old", "yesterday"]);

      const paid = await listRequests(A, "paid", null, 20);
      expect(paid.cards.map((c) => c.payName)).toEqual(["paid-overdue"]);
    });

    it("pages with keyset cursors bound to their tab", async () => {
      for (let i = 0; i < 5; i++) await createRequest(A, input({ payName: `r${i}`, dueDate: shift(i) }), randomUUID());
      const p1 = await listRequests(A, "active", null, 2);
      const p2 = await listRequests(A, "active", p1.nextCursor, 2);
      const p3 = await listRequests(A, "active", p2.nextCursor, 2);
      expect([...p1.cards, ...p2.cards, ...p3.cards].map((c) => c.payName)).toEqual(["r0", "r1", "r2", "r3", "r4"]);
      expect(p3.nextCursor).toBeNull();
      await expectApiError(listRequests(A, "paid", p1.nextCursor, 2), 400, "INVALID_CURSOR");
    });

    const settle = async (id: string) => {
      for (const u of [A, B, C]) {
        const a = await allocationOf(id, u);
        await recordPayment(u, a.id, a.allocated_amount_minor, randomUUID());
      }
    };

    it("Paid orders by posted date, not completion time", async () => {
      const ids: string[] = [];
      for (const n of ["p0", "p1", "p2"]) ids.push((await createRequest(A, input({ payName: n }), randomUUID())).id);
      for (const i of [2, 0, 1]) await settle(ids[i]!);
      const paid = await listRequests(A, "paid", null, 20);
      expect(paid.cards.map((c) => c.payName)).toEqual(["p2", "p1", "p0"]);
      expect(paid.cards[0]!.createdAt).toMatch(/^\d{4}-/);
    });

    it("unfiltered Paid pages like every other tab, newest posted first", async () => {
      for (let i = 0; i < 12; i++) await settle((await createRequest(A, input({ payName: `r${i}` }), randomUUID())).id);
      const p1 = await listRequests(A, "paid", null, 10);
      expect(p1).toMatchObject({ filtered: false });
      expect(p1.nextCursor).not.toBeNull();
      const p2 = await listRequests(A, "paid", p1.nextCursor, 10);
      expect([...p1.cards, ...p2.cards].map((c) => c.payName)).toEqual(Array.from({ length: 12 }, (_, i) => `r${11 - i}`));
      expect(p2.nextCursor).toBeNull();
    });

    it("filtered Paid pages through every match, with cursors bound to the filter", async () => {
      for (let i = 0; i < 12; i++) await settle((await createRequest(A, input({ payName: `r${i}` }), randomUUID())).id);
      const f = { from: null, to: null, userId: A };
      const names: string[] = [];
      let cursor: string | null = null;
      do {
        const page: Awaited<ReturnType<typeof listRequests>> = await listRequests(A, "paid", cursor, 5, f);
        expect(page).toMatchObject({ filtered: true });
        names.push(...page.cards.map((c) => c.payName));
        cursor = page.nextCursor;
        if (cursor) await expectApiError(listRequests(A, "paid", cursor, 5, { ...f, userId: B }), 400, "INVALID_CURSOR");
      } while (cursor);
      expect(names).toEqual(Array.from({ length: 12 }, (_, i) => `r${11 - i}`));
    });

    it("filters by person (posted or has a share) and narrows the tab counts", async () => {
      await createRequest(A, input({ payName: "a-all" }), randomUUID());
      await createRequest(B, input({ payName: "b-bc", participantIds: [B, C] }), randomUUID());
      await createRequest(B, input({ payName: "b-ac", participantIds: [A, C] }), randomUUID());
      const names = async (userId: string) =>
        (await listRequests(A, "active", null, 20, { from: null, to: null, userId })).cards.map((c) => c.payName).sort();
      expect(await names(A)).toEqual(["a-all", "b-ac"]);
      expect(await names(B)).toEqual(["a-all", "b-ac", "b-bc"]); // b-ac: B posted it without a share
      expect(await names(C)).toEqual(["a-all", "b-ac", "b-bc"]);
      const counts = (await listRequests(A, "active", null, 20, { from: null, to: null, userId: A })).counts;
      expect(counts).toEqual({ active: 2, overdue: 0, paid: 0, cancelled: 0 });
    });

    it("filters by inclusive and open-ended due dates", async () => {
      await createRequest(A, input({ dueDate: shift(7) }), randomUUID());
      const run = async (from: string | null, to: string | null) =>
        (await listRequests(A, "active", null, 20, { from, to, userId: null })).cards.length;
      expect(await run(shift(7), shift(7))).toBe(1);
      expect(await run(shift(7), null)).toBe(1);
      expect(await run(null, shift(7))).toBe(1);
      expect(await run(shift(8), null)).toBe(0);
      expect(await run(null, shift(6))).toBe(0);
    });

    it("POST PAY lists overdue first, then active, and drops settled or unassigned shares", async () => {
      const soon = (await createRequest(B, input({ payName: "soon", dueDate: shift(2) }), randomUUID())).id;
      await createRequest(B, input({ payName: "late", dueDate: shift(-2) }), randomUUID());
      await createRequest(B, input({ payName: "not mine", participantIds: [B, C] }), randomUUID());
      expect((await listPayable(A, null, 20)).cards.map((c) => c.payName)).toEqual(["late", "soon"]);

      const a = await allocationOf(soon, A);
      await recordPayment(A, a.id, a.allocated_amount_minor, randomUUID());
      expect((await listPayable(A, null, 20)).cards.map((c) => c.payName)).toEqual(["late"]);
      const pay = { from: null, to: null, userId: A, direction: "to-pay" as const };
      expect((await listRequests(C, "active", null, 20, pay)).counts.active).toBe(0);
      // Still visible on the shared dashboard for everyone.
      expect((await listRequests(C, "active", null, 20)).cards.some((c) => c.id === soon)).toBe(true);
    });

    it("never double-counts money across joins", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      for (const u of [A, B]) {
        const a = await allocationOf(u === A ? id : id, u);
        await recordPayment(u, a.id, "500", randomUUID());
        await recordPayment(u, a.id, "250", randomUUID());
      }
      const d = await getRequestDetail(C, id);
      expect(d.paidMinor).toBe("1500");
      expect(d.history).toHaveLength(4);
      expect(d.myShare?.paidMinor).toBe("0");
    });
  });

  describe("database guards", () => {
    it("blocks edits and deletes of financial records", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const a = await allocationOf(id, A);
      await recordPayment(A, a.id, "100", randomUUID());
      await expect(query(`UPDATE payments SET amount_minor = 1`)).rejects.toThrow(/immutable/);
      await expect(query(`DELETE FROM pay_requests`)).rejects.toThrow(/immutable/);
    });

    it("rejects a payment row for someone else's allocation even outside the service", async () => {
      const { id } = await createRequest(A, input(), randomUUID());
      const a = await allocationOf(id, A);
      await expect(
        query(`INSERT INTO payments (allocation_id, payer_user_id, amount_minor, idempotency_key, payload_hash) VALUES ($1, $2, 1, $3, '\\x00')`, [
          a.id,
          B,
          randomUUID(),
        ]),
      ).rejects.toThrow(/payments_owner_fk/);
    });
  });

  describe("login limits on Netlify", () => {
    // Netlify's runtime keeps each request's context in this store; getContext() reads it.
    const store = (globalThis as Record<symbol, unknown>)[
      Symbol.for("@netlify/functions/request-context-store")
    ] as AsyncLocalStorage<{ context: { ip: string } }>;

    /** A failed login from an address, optionally with a forged header. */
    const attempt = (ip: string, name: string, forged = "9.9.9.9") => {
      const req = new Request("http://localhost:3000/api/auth/login", {
        headers: { "x-forwarded-for": forged, "x-nf-client-connection-ip": forged },
      });
      return store.run({ context: { ip } }, () => login(clientIp(req), name, "wrong password"));
    };

    it("one visitor using up the limit doesn't block others, and forged headers don't help", async () => {
      for (let i = 0; i < 60; i++) {
        await expectApiError(attempt("203.0.113.1", `nobody-${i}`, `10.0.0.${i}`), 401, "INVALID_CREDENTIALS");
      }
      await expectApiError(attempt("203.0.113.1", "nobody-60", "10.0.0.60"), 429, "RATE_LIMITED");
      await expectApiError(attempt("198.51.100.2", "someone"), 401, "INVALID_CREDENTIALS");
    });

    it("eight wrong passwords from one visitor don't block that member elsewhere", async () => {
      for (let i = 0; i < 8; i++) await expectApiError(attempt("203.0.113.1", "mika"), 401, "INVALID_CREDENTIALS");
      await expectApiError(attempt("203.0.113.1", "mika"), 429, "RATE_LIMITED");
      await expectApiError(attempt("198.51.100.2", "mika"), 401, "INVALID_CREDENTIALS");
    });

    it("shares one bucket when no trusted address is available", () => {
      const req = new Request("http://localhost:3000", { headers: { "x-forwarded-for": "9.9.9.9" } });
      expect(clientIp(req)).toBe("direct");
    });
  });

  describe("auth primitives", () => {
    it("hashes with Argon2id and verifies without normalizing", async () => {
      const h = await hashPassword("correct horse battery staple ");
      expect(h.startsWith("$argon2id$")).toBe(true);
      expect(h).toMatch(/m=19456,t=2,p=1/);
      expect(await verifyPassword(h, "correct horse battery staple ")).toBe(true);
      expect(await verifyPassword(h, "correct horse battery staple")).toBe(false);
    });

    it("stores only token hashes and enforces expiry and revocation", async () => {
      const issued = await createSession(getPool(), A);
      const { rows } = await query<{ token_hash: Buffer }>(`SELECT token_hash FROM sessions`);
      expect(rows[0]!.token_hash.toString("base64url")).not.toBe(issued.token);
      expect((await findLiveSession(issued.token))?.user_id).toBe(A);

      await query(`UPDATE sessions SET last_seen_at = now() - interval '25 hours'`);
      expect(await findLiveSession(issued.token)).toBeNull();

      const again = await createSession(getPool(), A);
      await revokeAllSessions(getPool(), A);
      expect(await findLiveSession(again.token)).toBeNull();

      const deactivated = await createSession(getPool(), B);
      await query(`UPDATE users SET is_active = false WHERE id = $1`, [B]);
      expect(await findLiveSession(deactivated.token)).toBeNull();
    });

    it("gives 'keep me signed in' sessions a longer absolute and idle lifetime", async () => {
      const normal = await createSession(getPool(), A);
      const kept = await createSession(getPool(), A, { persistent: true });
      expect(normal.persistent).toBe(false);
      expect(kept.persistent).toBe(true);
      const days = (d: Date) => (d.getTime() - Date.now()) / 86_400_000;
      expect(days(normal.expiresAt)).toBeCloseTo(7, 0);
      expect(days(kept.expiresAt)).toBeCloseTo(30, 0);
      expect((await findLiveSession(kept.token))?.persistent).toBe(true);

      // Two days idle: the default session is gone, the persistent one survives.
      await query(`UPDATE sessions SET last_seen_at = now() - interval '2 days'`);
      expect(await findLiveSession(normal.token)).toBeNull();
      expect((await findLiveSession(kept.token))?.user_id).toBe(A);

      // Past the 14-day idle window, the persistent session ends too.
      await query(`UPDATE sessions SET last_seen_at = now() - interval '15 days'`);
      expect(await findLiveSession(kept.token)).toBeNull();
    });
  });
});
