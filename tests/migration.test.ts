// Moves pre-0.3.0 data through migration 006, in the same wiped test database.
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../scripts/migrate";

const TEST_URL = process.env.TEST_DATABASE_URL;
const ready = !!TEST_URL && new URL(TEST_URL).pathname.endsWith("_test");
const dir = path.resolve(import.meta.dirname, "..", "migrations");

describe.skipIf(!ready)("migration 006", () => {
  let db: pg.Client;
  const run = (login?: string) => migrate(TEST_URL!, () => {}, login);

  beforeEach(async () => {
    await db?.end();
    db = new pg.Client({ connectionString: TEST_URL });
    await db.connect();
    await db.query(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;
      CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    for (const f of readdirSync(dir).sort().filter((f) => f < "006")) {
      await db.query(readFileSync(path.join(dir, f), "utf8"));
      await db.query(`INSERT INTO schema_migrations (name) VALUES ($1)`, [f]);
    }
  });
  afterAll(() => db?.end());

  async function legacy(login: string, display: string, active = true) {
    const { rows } = await db.query(
      `INSERT INTO users (login_name, display_name, password_hash, is_active) VALUES ($1, $2, 'x', $3) RETURNING id`, [login, display, active]);
    return rows[0].id as string;
  }

  it("moves every account, request and payment into Tropang Pochi, owned by kuyang", async () => {
    const [k, b] = [await legacy("kuyang", "Someone"), await legacy("ben", "Kuyang")];
    await legacy("gone", "Gone", false);
    const bill = (await db.query(
      `WITH r AS (INSERT INTO pay_requests (created_by, pay_name, due_date, total_amount_minor, currency, split_mode, creation_key, creation_payload_hash)
                  VALUES ($1, 'Old', '2026-01-01', 100, 'PHP', 'even', gen_random_uuid(), '\\x00') RETURNING id)
       INSERT INTO request_allocations (request_id, user_id, allocated_amount_minor) SELECT id, $2, 100 FROM r RETURNING id, request_id`, [k, b])).rows[0];
    await db.query(`INSERT INTO payments (allocation_id, payer_user_id, amount_minor, idempotency_key, payload_hash) VALUES ($1, $2, 40, gen_random_uuid(), '\\x00')`, [bill.id, b]);

    await run();
    const g = (await db.query(`SELECT id, name, created_by FROM bill_groups`)).rows;
    expect(g).toEqual([{ id: expect.any(String), name: "Tropang Pochi", created_by: k }]);
    expect((await db.query(`SELECT 1 FROM group_members WHERE left_at IS NULL`)).rowCount).toBe(3);
    expect((await db.query(`SELECT group_id FROM pay_requests`)).rows).toEqual([{ group_id: g[0].id }]);
    expect((await db.query(`SELECT paid_minor FROM request_balances`)).rows).toEqual([{ paid_minor: "40" }]);
    await expect(db.query(`UPDATE pay_requests SET group_id = group_id`)).rejects.toThrow(/immutable/);
    await expect(db.query(`INSERT INTO payments (allocation_id, payer_user_id, amount_minor, idempotency_key, payload_hash)
      VALUES ($1, $2, 1, gen_random_uuid(), '\\x00')`, [bill.id, b])).rejects.toThrow(/not a current member|recorder_required/);
    await run(); // nothing left to apply
  });

  it("stops and changes nothing without an active kuyang", async () => {
    await legacy("ben", "Kuyang");
    await expect(run()).rejects.toThrow(/006_groups.*login name/);
    await legacy("kuyang", "K", false);
    await expect(run()).rejects.toThrow(/006_groups/);
    expect((await db.query(`SELECT to_regclass('bill_groups') AS t`)).rows[0].t).toBeNull();
    expect((await db.query(`SELECT 1 FROM schema_migrations WHERE name LIKE '006%'`)).rowCount).toBe(0);
  });

  it("accepts another creator on a local database only", async () => {
    const m = await legacy("mika", "Mika");
    await expect(migrate("postgres://u:p@db.example.com/pochi", () => {}, "mika")).rejects.toThrow(/local database/);
    await expect(run("nobody")).rejects.toThrow(/006_groups/);
    await run("mika");
    expect((await db.query(`SELECT created_by FROM bill_groups`)).rows).toEqual([{ created_by: m }]);
  });

  it("works on an empty database without making a group", async () => {
    await run();
    expect((await db.query(`SELECT 1 FROM bill_groups`)).rowCount).toBe(0);
  });
});
