// Loads .env.local for owner scripts (Next.js does this itself for the app).
import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { supabaseAdminUrl } from "./_supabase";

const root = path.resolve(import.meta.dirname, "..");
for (const file of [".env.local", ".env"]) {
  const p = path.join(root, file);
  if (existsSync(p)) {
    try {
      process.loadEnvFile(p);
    } catch {
      /* ignore malformed optional env file */
    }
  }
}

export const projectRoot = root;

// `--remote`: point owner scripts at the hosted Supabase database (owner connection from
// .env.supabase.local) instead of the local one. Only account scripts and migrations allow it.
const REMOTE_ALLOWED = new Set(["provision-user", "reset-password", "deactivate-user", "migrate"]);
if (process.argv.slice(2).includes("--remote")) {
  const script = path.basename(process.argv[1] ?? "").replace(/\.[cm]?[jt]s$/, "");
  if (!REMOTE_ALLOWED.has(script)) {
    console.error(`--remote is not allowed for ${script}. It only works with account scripts and migrations.`);
    process.exit(1);
  }
  try {
    const url = supabaseAdminUrl();
    process.env.DATABASE_URL = url.href;
    console.log(`Using the Supabase database (${url.hostname}).`);
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
}

export function parseArgs(argv = process.argv.slice(2)): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("--")) {
      const [k, v] = a.slice(2).split("=", 2);
      if (v !== undefined) out[k!] = v;
      else if (argv[i + 1] && !argv[i + 1]!.startsWith("--")) out[k!] = argv[++i]!;
      else out[k!] = "true";
    }
  }
  return out;
}

/** Visible prompt. */
export async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const answer = await new Promise<string>((resolve) => rl.question(question, resolve));
  rl.close();
  return answer;
}

/** Hidden prompt: input is never echoed, logged, or kept in shell history. */
export async function askHidden(question: string): Promise<string> {
  if (!process.stdin.isTTY) {
    // Protected secret input (e.g. piped from a secret manager): read one line from stdin.
    const rl = createInterface({ input: process.stdin });
    for await (const line of rl) {
      rl.close();
      return line;
    }
    return "";
  }
  let muted = false;
  const output = new Writable({
    write(chunk, _enc, cb) {
      if (!muted) process.stdout.write(chunk);
      cb();
    },
  });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  process.stdout.write(question);
  muted = true;
  const answer = await new Promise<string>((resolve) => rl.question("", resolve));
  muted = false;
  rl.close();
  process.stdout.write("\n");
  return answer;
}
