import "server-only";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { GROUP_COOKIE, dashboardUrl } from "@/shared/group-links";
import { ApiError } from "./http";
import { resolveGroup } from "./services/groups";
import type { Group } from "@/shared/dto";

/** Runs a page's data loading, showing the not-found page for anything the viewer can't see. */
export async function orNotFound<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }
}

/** The group named in the address, or the remembered or oldest one when none is named. */
export async function pageGroup(viewerId: string, raw: string | string[] | undefined): Promise<Group | null> {
  const remembered = (await cookies()).get(GROUP_COOKIE)?.value;
  return orNotFound(() => resolveGroup(viewerId, typeof raw === "string" ? raw : undefined, remembered));
}

/** For forms that write: the group must be named and active, never guessed. */
export async function writableGroup(viewerId: string, raw: string | string[] | undefined): Promise<Group> {
  if (typeof raw !== "string") redirect("/");
  const group = await pageGroup(viewerId, raw);
  if (!group) redirect("/");
  if (group.state !== "active") redirect(dashboardUrl(group.id));
  return group;
}
