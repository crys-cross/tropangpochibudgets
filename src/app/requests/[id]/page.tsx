import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageSession } from "@/server/auth/session";
import { ApiError, isUuid } from "@/server/http";
import { listDirectory } from "@/server/services/users";
import { getRequestDetail } from "@/server/services/requests";
import { AppShell } from "@/components/AppShell";
import { RequestDetailView } from "@/components/detail/RequestDetailView";

export const metadata: Metadata = { title: "Pay details" };

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> };

export default async function RequestDetailPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { created } = await searchParams;
  const session = await requirePageSession(`/requests/${encodeURIComponent(id)}`);
  if (!isUuid(id)) notFound();
  let detail;
  try {
    detail = await getRequestDetail(session.user.id, id.toLowerCase());
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }
  const directory = detail.canCancel ? await listDirectory(session.user.id, detail.group.id, "members", "", null, 100) : null;
  return (
    <AppShell userName={session.user.displayName} back groupId={detail.group.id}>
      <RequestDetailView
        initial={detail}
        justCreated={created === "1"}
        editor={directory ? {
          me: session.user,
          group: detail.group,
          initialUsers: directory.users,
          nextCursor: directory.nextCursor,
          allowDelegation: process.env.ENABLE_DELEGATED_REQUESTS === "true",
        } : undefined}
      />
    </AppShell>
  );
}
