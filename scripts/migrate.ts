// Applies migrations/*.sql in order, each in its own transaction, tracked in schema_migrations.
import "./_env";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { parseArgs, projectRoot } from "./_env";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** `localCreatorLogin` names the Tropang Pochi group's creator (migration 006) on a local
 *  database that has no `kuyang` account. Any other database refuses it. */
export async function migrate(databaseUrl: string, log = console.log, localCreatorLogin = "") {
  if (localCreatorLogin) {
    const url = new URL(databaseUrl);
    if (!LOCAL_HOSTS.has(url.hostname) || url.searchParams.has("host")) {
      throw new Error("--local-creator-login only works on a local database.");
    }
  }
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
    const dir = path.join(projectRoot, "migrations");
    const files = readdirSync(dir).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
    const applied = new Set((await client.query<{ name: string }>(`SELECT name FROM schema_migrations`)).rows.map((r) => r.name));
    for (const file of files) {
      if (applied.has(file)) continue;
      const sql = readFileSync(path.join(dir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(`SELECT set_config('pochi.local_creator_login', $1, true)`, [localCreatorLogin]);
        await client.query(sql);
        await client.query(`INSERT INTO schema_migrations (name) VALUES ($1)`, [file]);
        await client.query("COMMIT");
        log(`Applied ${file}`);
      } catch (err) {
        await client.query("ROLLBACK");
        throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
      }
    }
  } finally {
    await client.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const url = process.argv.includes("--test") ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL is not set. Run `npm run db:start` first for local development.");
    process.exit(1);
  }
  migrate(url, console.log, parseArgs()["local-creator-login"])
    .then(() => console.log("Migrations up to date."))
    .catch((err) => {
      console.error(err.message);
      process.exit(1);
    });
}
