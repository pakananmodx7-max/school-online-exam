import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePageRole } from "@/lib/auth/session";

export default async function StudentLayout({ children }: { children: ReactNode }) {
  const { profile } = await requirePageRole(["student"]);
  return (
    <AppShell role={profile.role} fullName={profile.fullName} nav={[{ href: "/student", label: "การสอบของฉัน" }]}>
      {children}
    </AppShell>
  );
}
