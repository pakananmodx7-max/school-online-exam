import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { requirePageRole } from "@/lib/auth/session";

const NAV = [
  { href: "/admin", label: "ภาพรวม" },
  { href: "/admin/users", label: "ผู้ใช้" },
  { href: "/admin/users/import", label: "นำเข้ารายชื่อนักเรียน" },
  { href: "/admin/classrooms", label: "ห้องเรียน" },
  { href: "/admin/subjects", label: "รายวิชา" },
];

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { profile } = await requirePageRole(["academic_admin"]);
  return (
    <AppShell role={profile.role} fullName={profile.fullName} nav={NAV}>
      {children}
    </AppShell>
  );
}
