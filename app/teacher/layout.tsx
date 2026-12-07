import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePageRole } from "@/lib/auth/session";

export default async function TeacherLayout({ children }: { children: ReactNode }) {
  const { profile } = await requirePageRole(["teacher", "academic_admin"]);
  const nav = [{ href: "/teacher", label: "หน้าหลักครู" }];
  if (profile.role === "academic_admin") nav.push({ href: "/admin", label: "ฝ่ายวิชาการ" });
  return (
    <AppShell role={profile.role} fullName={profile.fullName} nav={nav}>
      {children}
    </AppShell>
  );
}
