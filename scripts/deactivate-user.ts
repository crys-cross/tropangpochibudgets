// Deactivate (or --reactivate) an account. Financial history is kept; sessions are revoked.
//   npm run user:deactivate -- --login mika
import { ask, parseArgs } from "./_env";
import { getPool, withTransaction } from "@/server/db";
import { revokeAllSessions } from "@/server/auth/sessions-db";
import { normalizeLoginName } from "@/server/validation";

async function main() {
  const args = parseArgs();
  const loginName = normalizeLoginName(args.login ?? (await ask("Login name: ")));
  const activate = args.reactivate === "true";
  const found = await withTransaction(async (c) => {
    const { rows } = await c.query<{ id: string; display_name: string }>(
      `UPDATE users SET is_active = $2, updated_at = now() WHERE login_name = $1 RETURNING id, display_name`,
      [loginName, activate],
    );
    if (rows[0] && !activate) await revokeAllSessions(c, rows[0].id);
    return rows[0];
  });
  if (!found) throw new Error(`No account with login name "${loginName}".`);
  console.log(activate ? `Reactivated ${found.display_name}.` : `Deactivated ${found.display_name}; their sessions were signed out.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => getPool().end());
