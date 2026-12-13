// Owner-only: create an account. The initial password is read from a hidden prompt (or piped
// from a secret manager), never from argv, a committed file, or shell history.
//   npm run user:provision -- --login mika --name "Mika" [--remote] [--generate-password]
import { ask, askHidden, parseArgs } from "./_env";
import { randomPassword } from "./_supabase";
import { getPool } from "@/server/db";
import { hashPassword, passwordProblem } from "@/server/auth/password";
import { LOGIN_NAME_RE, normalizeLoginName } from "@/server/validation";

async function main() {
  const args = parseArgs();
  const loginName = normalizeLoginName(args.login ?? (await ask("Login name: ")));
  if (!LOGIN_NAME_RE.test(loginName)) {
    throw new Error("Login names are 3–64 characters: lowercase letters, numbers, dots, underscores, or hyphens.");
  }
  const displayName = (args.name ?? (await ask("Display name: "))).trim();
  if (!displayName || displayName.length > 100) throw new Error("Display name must be 1–100 characters.");

  const generated = args["generate-password"] === "true";
  const password = generated ? randomPassword() : await askHidden("Initial password (hidden): ");
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);
  if (!generated && process.stdin.isTTY) {
    const again = await askHidden("Repeat password: ");
    if (again !== password) throw new Error("Passwords did not match.");
  }

  const hash = await hashPassword(password);
  const { rows } = await getPool().query<{ id: string }>(
    `INSERT INTO users (login_name, display_name, password_hash, must_change_password, is_active)
     VALUES ($1, $2, $3, true, true)
     ON CONFLICT (login_name) DO NOTHING
     RETURNING id`,
    [loginName, displayName, hash],
  );
  if (!rows[0]) throw new Error(`An account with login name "${loginName}" already exists.`);
  console.log(`Created ${displayName} (${loginName}). They must change the password at first login.`);
  if (generated) console.log(`Temporary password: ${password}`);
  console.log("Share the initial password privately, outside the app.");
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => getPool().end());
