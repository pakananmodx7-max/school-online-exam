import type { ReactNode } from "react";
import { StudentShell } from "@/components/shell/student-shell";
import { requirePageRole } from "@/lib/auth/session";

export default async function StudentLayout({ children }: { children: ReactNode }) {
  const { profile } = await requirePageRole(["student"]);
  return (
    <StudentShell fullName={profile.fullName} studentCode={profile.studentCode}>
      {children}
    </StudentShell>
  );
}
