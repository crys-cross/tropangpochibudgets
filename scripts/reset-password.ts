// Owner-assisted reset: new hash + forced change + every session revoked, in one transaction.
//   npm run user:reset-password -- --login mika [--remote] [--generate-password]
import { ask, askHidden, parseArgs } from "./_env";
import { randomPassword } from "./_supabase";
import { getPool, withTransaction } from "@/server/db";
import { hashPassword, passwordProblem } from "@/server/auth/password";
import { revokeAllSessions } from "@/server/auth/sessions-db";
import { normalizeLoginName } from "@/server/validation";

async function main() {
  const args = parseArgs();
  const loginName = normalizeLoginName(args.login ?? (await ask("Login name: ")));
  const generated = args["generate-password"] === "true";
  const password = generated ? randomPassword() : await askHidden("Temporary password (hidden): ");
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  const hash = await hashPassword(password);

  const found = await withTransaction(async (c) => {
    const { rows } = await c.query<{ id: string; display_name: string }>(
      `UPDATE users SET password_hash = $2, must_change_password = true, updated_at = now()
        WHERE login_name = $1 RETURNING id, display_name`,
      [loginName, hash],
    );
    if (rows[0]) await revokeAllSessions(c, rows[0].id);
    return rows[0];
  });
  if (!found) throw new Error(`No account with login name "${loginName}".`);
  console.log(`Reset ${found.display_name}. All their sessions were signed out; they must change the password at next login.`);
  if (generated) console.log(`Temporary password: ${password}`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => getPool().end());
