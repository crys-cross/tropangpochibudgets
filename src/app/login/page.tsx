import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentSession, safeNextPath } from "@/server/auth/session";
import { LoginScreen } from "@/components/login/LoginScreen";

export const metadata: Metadata = { title: "Log in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const session = await getCurrentSession();
  const { next } = await searchParams;
  if (session) redirect(session.user.mustChangePassword ? "/change-password" : safeNextPath(next));
  return <LoginScreen next={safeNextPath(next)} />;
}
