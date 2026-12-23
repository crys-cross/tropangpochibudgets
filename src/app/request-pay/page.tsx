import type { Metadata } from "next";
import { requirePageSession } from "@/server/auth/session";
import { listDirectory } from "@/server/services/users";
import { AppShell } from "@/components/AppShell";
import { RequestPayForm } from "@/components/request-pay/RequestPayForm";

export const metadata: Metadata = { title: "Request pay" };

export default async function RequestPayPage() {
  const session = await requirePageSession("/request-pay");
  const directory = await listDirectory("", null, 100);
  return (
    <AppShell userName={session.user.displayName} back>
      <RequestPayForm allowDelegation={process.env.ENABLE_DELEGATED_REQUESTS === "true"} me={session.user} initialUsers={directory.users} nextCursor={directory.nextCursor} />
    </AppShell>
  );
}
