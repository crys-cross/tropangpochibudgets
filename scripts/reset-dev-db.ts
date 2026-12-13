// LOCAL DEVELOPMENT ONLY: drops and recreates the schema, then re-applies migrations.
//   npx tsx scripts/reset-dev-db.ts [--test]
import { parseArgs } from "./_env";
import pg from "pg";
import { migrate } from "./migrate";

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("Refusing to reset a production database.");
  const args = parseArgs();
  const url = args.test === "true" ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL;
  if (!url) throw new Error("Database URL is not set.");
  const host = new URL(url).hostname;
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) throw new Error(`Refusing to reset non-local database host ${host}.`);
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`);
  await client.end();
  await migrate(url);
  console.log("Development database reset.");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
