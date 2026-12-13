import "server-only";
import pg from "pg";
import { getConfig } from "./config";

// DATE columns are calendar dates: keep them as "YYYY-MM-DD" strings so they never shift
// through a JavaScript Date/timezone conversion. BIGINT (int8) already arrives as a string.
pg.types.setTypeParser(pg.types.builtins.DATE, (v: string) => v);

const globalForDb = globalThis as unknown as { __pochiPool?: pg.Pool };

export function getPool(): pg.Pool {
  if (!globalForDb.__pochiPool) {
    globalForDb.__pochiPool = new pg.Pool({
      connectionString: getConfig().databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      application_name: "tropang-pochi",
    });
  }
  return globalForDb.__pochiPool;
}

export type Db = pg.PoolClient | pg.Pool;

export function query<R extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
  db: Db = getPool(),
) {
  return db.query<R>(text, params);
}

type TxOptions = { isolation?: "READ COMMITTED" | "REPEATABLE READ"; readOnly?: boolean };

/** Runs fn inside one transaction; rolls back on any thrown error. */
export async function withTransaction<T>(fn: (client: pg.PoolClient) => Promise<T>, opts: TxOptions = {}): Promise<T> {
  const client = await getPool().connect();
  try {
    const mode = `ISOLATION LEVEL ${opts.isolation ?? "READ COMMITTED"}${opts.readOnly ? " READ ONLY" : ""}`;
    await client.query(`BEGIN ${mode}`);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Read-only consistent snapshot. CURRENT_TIMESTAMP is fixed for the whole transaction,
 *  so every statement inside sees the same business date. */
export function withSnapshot<T>(fn: (client: pg.PoolClient) => Promise<T>) {
  return withTransaction(fn, { isolation: "REPEATABLE READ", readOnly: true });
}

export function isUniqueViolation(err: unknown, constraint?: string): boolean {
  const e = err as { code?: string; constraint?: string };
  return e?.code === "23505" && (!constraint || e.constraint === constraint);
}
