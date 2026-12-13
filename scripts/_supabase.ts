// Helpers for the hosted Supabase database. Secrets live only in `.env.supabase.local`
// (gitignored by the `.env.*.local` pattern) and are never printed in full.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomInt } from "node:crypto";
import path from "node:path";
import { parseEnv } from "node:util";

export const SUPABASE_ENV_FILE = path.resolve(import.meta.dirname, "..", ".env.supabase.local");

export function readSupabaseEnv(): Record<string, string> {
  if (!existsSync(SUPABASE_ENV_FILE)) return {};
  return parseEnv(readFileSync(SUPABASE_ENV_FILE, "utf8")) as Record<string, string>;
}

/** Sets (or replaces) keys in `.env.supabase.local`, keeping every other line as is. */
export function writeSupabaseEnv(values: Record<string, string>) {
  const lines = existsSync(SUPABASE_ENV_FILE) ? readFileSync(SUPABASE_ENV_FILE, "utf8").split(/\r?\n/) : [];
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const i = lines.findIndex((l) => l.startsWith(`${key}=`));
    if (i >= 0) lines[i] = line;
    else {
      if (lines.length && lines[lines.length - 1] === "") lines.pop();
      lines.push(line, "");
    }
  }
  writeFileSync(SUPABASE_ENV_FILE, lines.join("\n"), { mode: 0o600 });
}

/**
 * Validates the owner URL and normalizes TLS. pg 8.x treats `sslmode=require` as full
 * certificate verification, which Supabase's private CA fails; `uselibpqcompat=true` gives
 * libpq semantics instead: always encrypted, like Supabase's documented default. An explicit
 * `sslmode=verify-full` + `sslrootcert` from the user is kept untouched.
 */
export function normalizeSupabaseUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("SUPABASE_ADMIN_URL is not a valid URL. Copy it again from Supabase → Connect.");
  }
  if (!/^postgres(ql)?:$/.test(url.protocol)) throw new Error("SUPABASE_ADMIN_URL must start with postgresql://");
  if (["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname)) {
    throw new Error("SUPABASE_ADMIN_URL points at a local database, not Supabase.");
  }
  if (!url.password || /YOUR-PASSWORD/i.test(url.password)) {
    throw new Error("SUPABASE_ADMIN_URL has no real password. Replace [YOUR-PASSWORD] with your database password.");
  }
  if (url.searchParams.get("sslmode") !== "verify-full") {
    url.searchParams.set("sslmode", "require");
    url.searchParams.set("uselibpqcompat", "true");
  }
  return url;
}

/** Project ref from a Supavisor username (`postgres.<ref>`). */
export function projectRef(url: URL): string {
  const [, ref] = decodeURIComponent(url.username).split(".");
  if (!ref || !url.hostname.endsWith(".pooler.supabase.com")) {
    throw new Error(
      "Use the Session pooler connection string (Supabase → Connect → Session pooler, port 5432). " +
        "Its user looks like postgres.<project-ref> and its host ends in .pooler.supabase.com.",
    );
  }
  return ref;
}

/** Owner URL from `.env.supabase.local`, validated and TLS-normalized. */
export function supabaseAdminUrl(): URL {
  const raw = readSupabaseEnv().SUPABASE_ADMIN_URL;
  if (!raw) {
    throw new Error(
      `SUPABASE_ADMIN_URL is missing. Put it in ${path.basename(SUPABASE_ENV_FILE)} in the project root:\n` +
        "  SUPABASE_ADMIN_URL=<Supabase → Connect → Session pooler URI, with your database password>",
    );
  }
  const url = normalizeSupabaseUrl(raw);
  projectRef(url);
  return url;
}

/** Shows host and user, hides the password. */
export function maskUrl(url: URL): string {
  const copy = new URL(url.href);
  if (copy.password) copy.password = "****";
  return copy.href;
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
/** Random password without look-alike characters (0/O, 1/l/I). */
export function randomPassword(length = 20): string {
  let out = "";
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}
