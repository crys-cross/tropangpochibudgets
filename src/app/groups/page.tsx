import type { Metadata } from "next";
import { requirePageSession } from "@/server/auth/session";
import { pageGroup } from "@/server/page-group";
import { listGroups } from "@/server/services/groups";
import { AppShell } from "@/components/AppShell";
import { Groups } from "@/components/groups/Groups";
import { groupsUrl } from "@/shared/group-links";

export const metadata: Metadata = { title: "Groups" };

export default async function GroupsPage({ searchParams }: { searchParams: Promise<{ group?: string }> }) {
  const { group: raw } = await searchParams;
  const session = await requirePageSession(groupsUrl(typeof raw === "string" ? raw : undefined));
  const current = await pageGroup(session.user.id, raw);
  return (
    <AppShell userName={session.user.displayName} back groupId={current?.id}>
      <Groups initial={await listGroups(session.user.id)} currentId={current?.id ?? null} />
    </AppShell>
  );
}
