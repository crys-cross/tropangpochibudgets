import type { Metadata } from "next";
import { requirePageSession } from "@/server/auth/session";
import { pageGroup } from "@/server/page-group";
import { listGroups } from "@/server/services/groups";
import { listRequests } from "@/server/services/requests";
import { AppShell } from "@/components/AppShell";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { NoGroup } from "@/components/dashboard/NoGroup";
import { dashboardUrl } from "@/shared/group-links";
import { TABS, type Tab } from "@/shared/dto";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ tab?: string; group?: string }> }) {
  const { tab: rawTab, group: rawGroup } = await searchParams;
  const tab: Tab = TABS.includes(rawTab as Tab) ? (rawTab as Tab) : "active";
  const session = await requirePageSession(typeof rawGroup === "string" ? dashboardUrl(rawGroup, tab) : tab === "active" ? "/" : `/?tab=${tab}`);
  const group = await pageGroup(session.user.id, rawGroup);
  if (!group) {
    return (
      <AppShell userName={session.user.displayName}>
        <NoGroup me={session.user} hasPast={(await listGroups(session.user.id)).length > 0} />
      </AppShell>
    );
  }
  const initial = await listRequests(session.user.id, group.id, tab, null, 20);
  return (
    <AppShell userName={session.user.displayName}>
      <Dashboard key={group.id} me={session.user} initial={initial} />
    </AppShell>
  );
}
