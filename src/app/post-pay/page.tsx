import type { Metadata } from "next";
import { requirePageSession } from "@/server/auth/session";
import { isUuid } from "@/server/http";
import { orNotFound, writableGroup } from "@/server/page-group";
import { listPayable } from "@/server/services/requests";
import { AppShell } from "@/components/AppShell";
import { PostPay } from "@/components/post-pay/PostPay";
import { postPayUrl } from "@/shared/group-links";

export const metadata: Metadata = { title: "Post pay" };

type Query = { group?: string; owner?: string; allocation?: string };

export default async function PostPayPage({ searchParams }: { searchParams: Promise<Query> }) {
  const q = await searchParams;
  const uuid = (v: unknown) => (isUuid(v) ? v.toLowerCase() : undefined);
  const [owner, allocation] = [uuid(q.owner), uuid(q.allocation)];
  const session = await requirePageSession(isUuid(q.group) ? postPayUrl(q.group, { owner, allocation }) : "/");
  const group = await writableGroup(session.user.id, q.group);
  const initial = await orNotFound(() => listPayable(session.user.id, group.id, owner ?? session.user.id, null, 50, allocation ?? null));
  return (
    <AppShell userName={session.user.displayName} back groupId={group.id}>
      <PostPay key={`${group.id}:${owner}:${allocation}`} me={session.user} initial={initial} preselect={allocation ?? null} />
    </AppShell>
  );
}
