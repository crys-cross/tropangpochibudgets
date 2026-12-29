import "server-only";
import { withSnapshot } from "../db";
import { NAME_KEY, decodeCursor, encodeCursor } from "../cursor";
import { assertWritable, requireGroup } from "./groups";
import type { DirectoryPurpose, DirectoryUser } from "@/shared/dto";

// $2 is the group, $3 the viewer, $4 when the viewer left (or null).
const WHO: Record<DirectoryPurpose, string> = {
  // Can be added to a request.
  members: `u.is_active AND $3::uuid IS NOT NULL AND $4::timestamptz IS NULL AND EXISTS (
    SELECT 1 FROM group_members m WHERE m.group_id = $2 AND m.user_id = u.id AND m.left_at IS NULL)`,
  // Can be paid for: everyone else in the group, plus deactivated members who still owe.
  payers: `u.id <> $3 AND $4::timestamptz IS NULL AND EXISTS (
    SELECT 1 FROM group_members m WHERE m.group_id = $2 AND m.user_id = u.id AND m.left_at IS NULL)
    AND (u.is_active OR EXISTS (
      SELECT 1 FROM allocation_balances ab JOIN pay_requests r ON r.id = ab.request_id
       WHERE r.group_id = $2 AND ab.user_id = u.id AND ab.remaining_minor > 0
         AND NOT EXISTS (SELECT 1 FROM request_cancellations rc WHERE rc.request_id = r.id)))`,
  // Appears on a bill the viewer can see, including people who have since left.
  filter: `$3::uuid IS NOT NULL AND EXISTS (
    SELECT 1 FROM current_requests cr JOIN pay_requests r ON r.id = cr.id
     WHERE r.group_id = $2 AND ($4::timestamptz IS NULL OR r.created_at <= $4)
       AND (cr.requester_id = u.id OR EXISTS (
         SELECT 1 FROM allocation_balances ab WHERE ab.request_id = r.id AND ab.user_id = u.id)))`,
};

/** People in one group, exposing IDs and display names — never login names or auth data. */
export async function listDirectory(
  viewerId: string,
  groupId: string,
  purpose: DirectoryPurpose,
  search: string,
  rawCursor: string | null,
  limit: number,
) {
  return withSnapshot(async (c) => {
    const access = await requireGroup(c, viewerId, groupId);
    if (purpose !== "filter") assertWritable(access);
    const scope = `users:${groupId}:${purpose}`;
    const cursor = decodeCursor(rawCursor, scope, NAME_KEY);
    const params: unknown[] = [limit + 1, groupId, viewerId, access.leftAt];
    const where = [WHO[purpose]];
    const term = search.trim().slice(0, 100);
    if (term) {
      params.push(`%${term.replace(/[\\%_]/g, (m) => "\\" + m)}%`);
      where.push(`u.display_name ILIKE $${params.length}`);
    }
    if (cursor) {
      params.push(cursor.key, cursor.id);
      where.push(`(u.display_name, u.id) > ($${params.length - 1}, $${params.length}::uuid)`);
    }
    const { rows } = await c.query<{ id: string; display_name: string }>(
      `SELECT u.id, u.display_name FROM users u WHERE ${where.join(" AND ")} ORDER BY u.display_name, u.id LIMIT $1`,
      params,
    );
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];
    return {
      users: page.map((r): DirectoryUser => ({ id: r.id, displayName: r.display_name })),
      nextCursor: rows.length > limit && last ? encodeCursor({ scope, key: last.display_name, id: last.id }) : null,
    };
  });
}
