import type { Metadata } from "next";
import { requirePageSession } from "@/server/auth/session";
import { listPayable } from "@/server/services/requests";
import { AppShell } from "@/components/AppShell";
import { PostPay } from "@/components/post-pay/PostPay";

export const metadata: Metadata = { title: "Post pay" };

export default async function PostPayPage({ searchParams }: { searchParams: Promise<{ allocation?: string }> }) {
  const { allocation } = await searchParams;
  const session = await requirePageSession(allocation ? `/post-pay?allocation=${encodeURIComponent(allocation)}` : "/post-pay");
  const initial = await listPayable(session.user.id, null, 50);
  return (
    <AppShell userName={session.user.displayName} back>
      <PostPay initial={initial} preselect={typeof allocation === "string" ? allocation : null} />
    </AppShell>
  );
}
