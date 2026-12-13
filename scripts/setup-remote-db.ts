// One-command setup for the hosted Supabase database. Safe to run again (idempotent).
//   npm run db:setup-remote
// Reads SUPABASE_ADMIN_URL from .env.supabase.local, then:
//   1. applies migrations as the database owner,
//   2. creates/updates the restricted `pochi_app` login (password generated here, stored in
//      .env.supabase.local, never printed) and applies ops/runtime-role.sql,
//   3. keeps anon/authenticated (Supabase Data API roles) locked out,
//   4. checks pochi_app through the transaction pooler and writes NETLIFY_DATABASE_URL.
import { readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { projectRoot } from "./_env";
import { migrate } from "./migrate";
import {
  SUPABASE_ENV_FILE,
  maskUrl,
  projectRef,
  randomPassword,
  readSupabaseEnv,
  supabaseAdminUrl,
  writeSupabaseEnv,
} from "./_supabase";

const APP_ROLE = "pochi_app";

async function withClient<T>(url: string, fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: url, application_name: "tropang-pochi-setup" });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

/** ops/runtime-role.sql without its psql-only `CREATE ROLE ... :'app_password'` statement. */
function runtimeRoleSql(): string {
  const sql = readFileSync(path.join(projectRoot, "ops", "runtime-role.sql"), "utf8");
  return sql
    .split("\n")
    .filter((line) => !/^\s*CREATE ROLE\b/i.test(line))
    .join("\n");
}

async function main() {
  const adminUrl = supabaseAdminUrl();
  const ref = projectRef(adminUrl);
  console.log(`Supabase project ${ref} (${adminUrl.hostname})`);

  // 1. Schema.
  console.log("\n1/4 Applying migrations…");
  await migrate(adminUrl.href, (m) => console.log(`    ${m}`));
  console.log("    Migrations up to date.");

  // 2. Runtime role + grants + RLS policies, in one transaction.
  console.log(`\n2/4 Setting up the restricted ${APP_ROLE} login…`);
  let appPassword = readSupabaseEnv().POCHI_APP_PASSWORD;
  if (!appPassword) {
    appPassword = randomPassword(32);
    writeSupabaseEnv({ POCHI_APP_PASSWORD: appPassword }); // saved before use, so a crash can't lose it
  }
  await withClient(adminUrl.href, async (c) => {
    await c.query("BEGIN");
    try {
      const exists = (await c.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [APP_ROLE])).rowCount;
      const verb = exists ? "ALTER" : "CREATE";
      await c.query(`${verb} ROLE ${APP_ROLE} LOGIN PASSWORD ${c.escapeLiteral(appPassword)}`);
      await c.query(runtimeRoleSql());

      // 3. Supabase API roles: no access to anything in public, now or for future objects.
      const apiRoles = (
        await c.query<{ rolname: string }>(`SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated')`)
      ).rows.map((r) => r.rolname);
      if (apiRoles.length) {
        const list = apiRoles.join(", ");
        for (const kind of ["TABLES", "SEQUENCES", "FUNCTIONS"]) {
          await c.query(`REVOKE ALL ON ALL ${kind} IN SCHEMA public FROM ${list}`);
          await c.query(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ${kind} FROM ${list}`);
        }
      }
      // Every table, including schema_migrations, keeps RLS on.
      const tables = (
        await c.query<{ relname: string }>(
          `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r'`,
        )
      ).rows.map((r) => r.relname);
      for (const t of tables) await c.query(`ALTER TABLE ${c.escapeIdentifier(t)} ENABLE ROW LEVEL SECURITY`);

      await c.query("COMMIT");
      console.log(`    ${exists ? "Updated" : "Created"} ${APP_ROLE}; grants and RLS policies applied.`);
      console.log(`\n3/4 ${apiRoles.length ? `Revoked ${apiRoles.join("/")} access` : "No Data API roles found"}; RLS on for ${tables.length} tables.`);
    } catch (err) {
      await c.query("ROLLBACK").catch(() => {});
      throw err;
    }
  });

  // 4. Runtime connection: transaction pooler (port 6543) as pochi_app.<ref>.
  console.log(`\n4/4 Checking ${APP_ROLE} through the transaction pooler…`);
  const appUrl = new URL(adminUrl.href);
  appUrl.username = `${APP_ROLE}.${ref}`;
  appUrl.password = appPassword;
  appUrl.port = "6543";

  const adminUsers = await withClient(adminUrl.href, async (c) => (await c.query(`SELECT count(*)::int AS n FROM users`)).rows[0].n);
  const check = async () =>
    withClient(appUrl.href, async (c) => {
      const appUsers = (await c.query(`SELECT count(*)::int AS n FROM users`)).rows[0].n;
      if (appUsers !== adminUsers) throw new Error(`${APP_ROLE} sees ${appUsers} users but the owner sees ${adminUsers}: RLS policy missing.`);
      try {
        await c.query(`UPDATE payments SET id = id WHERE false`);
      } catch (err) {
        if ((err as { code?: string }).code === "42501") return appUsers;
        throw err;
      }
      throw new Error(`${APP_ROLE} was allowed to UPDATE payments. The ledger must be append-only.`);
    });

  let users: number | undefined;
  for (let attempt = 1; ; attempt++) {
    try {
      users = await check();
      break;
    } catch (err) {
      const msg = (err as Error).message;
      // The pooler can take a few seconds to pick up a brand-new login.
      if (attempt < 5 && /password authentication failed|tenant|not found|authentication/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 3000 * attempt));
        continue;
      }
      throw err;
    }
  }
  console.log(`    OK: ${APP_ROLE} can read (${users} accounts) and cannot change payments.`);

  writeSupabaseEnv({ NETLIFY_DATABASE_URL: appUrl.href });
  console.log(`\nDone. Netlify DATABASE_URL (full value saved as NETLIFY_DATABASE_URL in ${path.basename(SUPABASE_ENV_FILE)}):`);
  console.log(`    ${maskUrl(appUrl)}`);
}

main().catch((err) => {
  console.error(`\nSetup failed: ${err instanceof Error ? err.message : err}`);
  process.exitCode = 1;
});
