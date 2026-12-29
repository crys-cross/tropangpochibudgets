import "server-only";
import type pg from "pg";
import { isUniqueViolation, query, withSnapshot, withTransaction } from "../db";
import { ApiError, isUuid } from "../http";
import type { Group, GroupRow } from "@/shared/dto";

// Groups (ARCHITECTURE.md §5.10). Every read and write of a bill goes through requireGroup or
// requireRequestGroup. Writes lock the group row first, so nobody can be billed while leaving.

/** The viewer's access. `leftAt` limits a past member to requests posted before they left. */
export type Access = Group & { leftAt: string | null };

const notFound = (what: string) => new ApiError(404, "NOT_FOUND", `That ${what} does not exist.`);

export async function requireGroup(c: pg.PoolClient, viewerId: string, groupId: string, lock = false, what = "group"): Promise<Access> {
  if (lock) await c.query(`SELECT id FROM bill_groups WHERE id = $1 FOR UPDATE`, [groupId]);
  // A separate statement, so it sees whatever committed while we waited for the lock.
  const { rows } = await c.query<{ id: string; name: string; mine: boolean; disabled: boolean; left_at: string | null }>(
    `SELECT g.id, g.name, g.created_by = $1 AS mine, g.disabled_at IS NOT NULL AS disabled, m.left_at::text AS left_at
       FROM bill_groups g JOIN group_members m ON m.group_id = g.id AND m.user_id = $1
      WHERE g.id = $2`,
    [viewerId, groupId],
  );
  const g = rows[0];
  if (!g) throw notFound(what);
  const state = g.left_at ? "left" : g.disabled ? "disabled" : "active";
  return { id: g.id, name: g.name, role: g.mine ? "creator" : "invited", state, leftAt: g.left_at };
}

/** Locks the group and requires a current member of an active group. */
export async function requireWritableGroup(c: pg.PoolClient, viewerId: string, groupId: string, what?: string): Promise<Access> {
  const access = await requireGroup(c, viewerId, groupId, true, what);
  assertWritable(access);
  return access;
}

export function assertWritable(access: Access) {
  if (access.state === "active") return;
  throw new ApiError(
    409,
    "GROUP_READ_ONLY",
    access.state === "left" ? `You left ${access.name}, so you can only look back at it.` : `${access.name} is disabled, so it can only be viewed.`,
  );
}

/** Access through a request's own group. Outsiders and requests posted after leaving look missing. */
export async function requireRequestGroup(c: pg.PoolClient, viewerId: string, requestId: string, write = false, what = "request"): Promise<Access> {
  const { rows } = await c.query<{ group_id: string }>(
    `SELECT r.group_id FROM pay_requests r
       JOIN group_members m ON m.group_id = r.group_id AND m.user_id = $1
      WHERE r.id = $2 AND (m.left_at IS NULL OR r.created_at <= m.left_at)`,
    [viewerId, requestId],
  );
  if (!rows[0]) throw notFound(what);
  return write ? requireWritableGroup(c, viewerId, rows[0].group_id, what) : requireGroup(c, viewerId, rows[0].group_id, false, what);
}

export const toGroup = ({ id, name, role, state }: Access): Group => ({ id, name, role, state });

/** Every group the member has ever been in, oldest membership first, with what they owe in each. */
export async function listGroups(viewerId: string): Promise<GroupRow[]> {
  const { rows } = await query<{ id: string; name: string; mine: boolean; disabled: boolean; has_left: boolean; owed: string }>(
    `SELECT g.id, g.name, g.created_by = $1 AS mine, g.disabled_at IS NOT NULL AS disabled,
            m.left_at IS NOT NULL AS has_left, COALESCE(o.owed, 0)::bigint AS owed
       FROM group_members m
       JOIN bill_groups g ON g.id = m.group_id
       LEFT JOIN (
         SELECT r.group_id, SUM(ab.remaining_minor) AS owed
           FROM allocation_balances ab JOIN pay_requests r ON r.id = ab.request_id
          WHERE ab.user_id = $1
            AND NOT EXISTS (SELECT 1 FROM request_cancellations rc WHERE rc.request_id = r.id)
          GROUP BY r.group_id
       ) o ON o.group_id = g.id
      WHERE m.user_id = $1
      ORDER BY m.joined_at, g.id`,
    [viewerId],
  );
  return rows.map((g) => ({
    id: g.id,
    name: g.name,
    role: g.mine ? "creator" : "invited",
    state: g.has_left ? "left" : g.disabled ? "disabled" : "active",
    owedMinor: g.owed,
  }));
}

/** For pages. An explicit group must be the viewer's own. Without one, use the remembered group
 *  if it is still active, then the oldest active membership. */
export async function resolveGroup(viewerId: string, raw: string | undefined, remembered: string | undefined): Promise<Group | null> {
  if (raw !== undefined) {
    if (!isUuid(raw)) throw notFound("group");
    return withSnapshot(async (c) => toGroup(await requireGroup(c, viewerId, raw)));
  }
  const active = (await listGroups(viewerId)).filter((g) => g.state === "active");
  const pick = active.find((g) => g.id === remembered) ?? active[0];
  return pick ? { id: pick.id, name: pick.name, role: pick.role, state: pick.state } : null;
}

export async function createGroup(viewerId: string, name: string, key: string): Promise<{ group: Group; replayed: boolean }> {
  const group = (id: string): Group => ({ id, name, role: "creator", state: "active" });
  try {
    return await withTransaction(async (c) => {
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO bill_groups (name, created_by, creation_key) VALUES ($1, $2, $3) RETURNING id`,
        [name, viewerId, key],
      );
      await c.query(`INSERT INTO group_members (group_id, user_id) VALUES ($1, $2)`, [rows[0]!.id, viewerId]);
      return { group: group(rows[0]!.id), replayed: false };
    });
  } catch (err) {
    if (!isUniqueViolation(err, "bill_groups_creation_key_unique")) throw err;
    const { rows } = await query<{ id: string; name: string }>(
      `SELECT id, name FROM bill_groups WHERE created_by = $1 AND creation_key = $2`,
      [viewerId, key],
    );
    if (rows[0]?.name === name) return { group: group(rows[0].id), replayed: true };
    throw new ApiError(409, "IDEMPOTENCY_KEY_REUSED", "This submission was already used for a different group. Try again.");
  }
}

function assertCreator(access: Access, action: string) {
  if (access.role !== "creator") throw new ApiError(403, "NOT_YOUR_GROUP", `Only the person who made this group can ${action}.`);
}

/** Adds the account with this exact login name. Never lists or suggests names. */
export async function inviteMember(viewerId: string, groupId: string, loginName: string): Promise<{ displayName: string; already: boolean }> {
  return withTransaction(async (c) => {
    const access = await requireGroup(c, viewerId, groupId, true);
    assertCreator(access, "invite people");
    assertWritable(access);
    const { rows } = await c.query<{ id: string; display_name: string }>(
      `SELECT id, display_name FROM users WHERE login_name = $1 AND is_active FOR SHARE`,
      [loginName],
    );
    const user = rows[0];
    if (!user) {
      throw new ApiError(422, "UNKNOWN_LOGIN", "No active account has that exact login name.", {
        loginName: "Check the spelling with them, then try again.",
      });
    }
    const added = await c.query(
      `INSERT INTO group_members AS m (group_id, user_id) VALUES ($1, $2)
       ON CONFLICT (group_id, user_id) DO UPDATE SET left_at = NULL, joined_at = now() WHERE m.left_at IS NOT NULL`,
      [groupId, user.id],
    );
    return { displayName: user.display_name, already: added.rowCount === 0 };
  });
}

export async function leaveGroup(viewerId: string, groupId: string): Promise<void> {
  await withTransaction(async (c) => {
    const access = await requireGroup(c, viewerId, groupId, true);
    if (access.state === "left") return; // leaving twice is harmless
    if (access.role === "creator") throw new ApiError(403, "CREATOR_CANNOT_LEAVE", "You made this group, so you can't leave it. You can disable it instead.");
    assertWritable(access);
    const { rows } = await c.query<{ unpaid: number; posted: number }>(
      `SELECT COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM allocation_balances ab
                 WHERE ab.request_id = rb.request_id AND ab.user_id = $2 AND ab.remaining_minor > 0))::int AS unpaid,
              COUNT(*) FILTER (WHERE rb.created_by = $2 OR rb.effective_requester_id = $2)::int AS posted
         FROM request_balances rb JOIN pay_requests r ON r.id = rb.request_id
        WHERE r.group_id = $1 AND rb.cancelled_at IS NULL AND NOT rb.all_settled`,
      [groupId, viewerId],
    );
    const { unpaid, posted } = rows[0]!;
    const reasons = [
      unpaid ? `pay your ${unpaid} open share${unpaid === 1 ? "" : "s"}` : null,
      posted ? `cancel or finish the ${posted} open request${posted === 1 ? "" : "s"} you posted or are paid by` : null,
    ].filter(Boolean);
    if (reasons.length) throw new ApiError(409, "GROUP_NOT_CLEARED", `Before you leave ${access.name}, ${reasons.join(" and ")}.`);
    // After the lock, like request posting times, so the two can't be out of order.
    await c.query(`UPDATE group_members SET left_at = clock_timestamp() WHERE group_id = $1 AND user_id = $2`, [groupId, viewerId]);
  });
}

export async function disableGroup(viewerId: string, groupId: string): Promise<void> {
  await withTransaction(async (c) => {
    const access = await requireGroup(c, viewerId, groupId, true);
    assertCreator(access, "disable it");
    if (access.state === "disabled") return; // disabling twice is harmless
    const { rows } = await c.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM request_balances rb JOIN pay_requests r ON r.id = rb.request_id
        WHERE r.group_id = $1 AND rb.cancelled_at IS NULL AND NOT rb.all_settled`,
      [groupId],
    );
    const n = rows[0]!.n;
    if (n) {
      throw new ApiError(409, "GROUP_NOT_CLEARED", `${access.name} still has ${n} open request${n === 1 ? "" : "s"}. Every request must be paid or cancelled first.`);
    }
    await c.query(`UPDATE bill_groups SET disabled_at = clock_timestamp() WHERE id = $1`, [groupId]);
  });
}
