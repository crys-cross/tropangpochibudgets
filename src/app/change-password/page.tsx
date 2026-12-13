import type { Metadata } from "next";
import { requirePageSession } from "@/server/auth/session";
import { AppShell } from "@/components/AppShell";
import { ChangePasswordForm } from "@/components/ChangePasswordForm";

export const metadata: Metadata = { title: "Change password" };

export default async function ChangePasswordPage() {
  const session = await requirePageSession("/change-password", { allowRestricted: true });
  return (
    <AppShell userName={session.user.displayName} back={!session.user.mustChangePassword}>
      <ChangePasswordForm required={session.user.mustChangePassword} name={session.user.displayName} />
    </AppShell>
  );
}
