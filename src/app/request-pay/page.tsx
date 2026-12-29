import type { Metadata } from "next";
import { requirePageSession } from "@/server/auth/session";
import { isUuid } from "@/server/http";
import { writableGroup } from "@/server/page-group";
import { listDirectory } from "@/server/services/users";
import { AppShell } from "@/components/AppShell";
import { RequestPayForm } from "@/components/request-pay/RequestPayForm";
import { requestPayUrl } from "@/shared/group-links";

export const metadata: Metadata = { title: "Request pay" };

export default async function RequestPayPage({ searchParams }: { searchParams: Promise<{ group?: string }> }) {
  const { group: raw } = await searchParams;
  const session = await requirePageSession(isUuid(raw) ? requestPayUrl(raw) : "/");
  const group = await writableGroup(session.user.id, raw);
  const directory = await listDirectory(session.user.id, group.id, "members", "", null, 100);
  return (
    <AppShell userName={session.user.displayName} back groupId={group.id}>
      <RequestPayForm
        key={group.id}
        group={group}
        allowDelegation={process.env.ENABLE_DELEGATED_REQUESTS === "true"}
        me={session.user}
        initialUsers={directory.users}
        nextCursor={directory.nextCursor}
      />
    </AppShell>
  );
}
