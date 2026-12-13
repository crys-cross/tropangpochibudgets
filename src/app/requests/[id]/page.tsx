import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePageSession } from "@/server/auth/session";
import { ApiError, isUuid } from "@/server/http";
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
  return (
    <AppShell userName={session.user.displayName} back>
      <RequestDetailView initial={detail} justCreated={created === "1"} />
    </AppShell>
  );
}
