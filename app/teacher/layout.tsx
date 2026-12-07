import type { ReactNode } from "react";
import { teacherNav } from "@/components/shell/nav";
import { StaffShell } from "@/components/shell/staff-shell";
import { requirePageRole } from "@/lib/auth/session";

export default async function TeacherLayout({ children }: { children: ReactNode }) {
  const { profile } = await requirePageRole(["teacher", "academic_admin"]);
  const role = profile.role === "academic_admin" ? "academic_admin" : "teacher";
  return (
    <StaffShell role={role} fullName={profile.fullName} nav={teacherNav(role === "academic_admin")}>
      {children}
    </StaffShell>
  );
}
