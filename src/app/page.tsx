import type { Metadata } from "next";
import { requirePageSession } from "@/server/auth/session";
import { listRequests } from "@/server/services/requests";
import { AppShell } from "@/components/AppShell";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { TABS, type Tab } from "@/shared/dto";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: rawTab } = await searchParams;
  const tab: Tab = TABS.includes(rawTab as Tab) ? (rawTab as Tab) : "active";
  const session = await requirePageSession(tab === "active" ? "/" : `/?tab=${tab}`);
  const initial = await listRequests(session.user.id, tab, null, 20);
  return (
    <AppShell userName={session.user.displayName}>
      <Dashboard me={session.user} initial={initial} />
    </AppShell>
  );
}
