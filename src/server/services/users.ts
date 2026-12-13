import "server-only";
import { query } from "../db";
import { NAME_KEY, decodeCursor, encodeCursor } from "../cursor";
import type { DirectoryUser } from "@/shared/dto";

/** Active members only, exposing IDs and display names — never login names or auth data. */
export async function listDirectory(search: string, rawCursor: string | null, limit: number) {
  const cursor = decodeCursor(rawCursor, "users", NAME_KEY);
  const params: unknown[] = [limit + 1];
  const where = ["is_active"];
  const term = search.trim().slice(0, 100);
  if (term) {
    params.push(`%${term.replace(/[\\%_]/g, (m) => "\\" + m)}%`);
    where.push(`display_name ILIKE $${params.length}`);
  }
  if (cursor) {
    params.push(cursor.key, cursor.id);
    where.push(`(display_name, id) > ($${params.length - 1}, $${params.length}::uuid)`);
  }
  const { rows } = await query<{ id: string; display_name: string }>(
    `SELECT id, display_name FROM users WHERE ${where.join(" AND ")} ORDER BY display_name, id LIMIT $1`,
    params,
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    users: page.map((r): DirectoryUser => ({ id: r.id, displayName: r.display_name })),
    nextCursor: rows.length > limit && last ? encodeCursor({ scope: "users", key: last.display_name, id: last.id }) : null,
  };
}
