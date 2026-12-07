import type { ReactNode } from "react";
import { ADMIN_NAV } from "@/components/shell/nav";
import { StaffShell } from "@/components/shell/staff-shell";
import { requirePageRole } from "@/lib/auth/session";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const { profile } = await requirePageRole(["academic_admin"]);
  return (
    <StaffShell role="academic_admin" fullName={profile.fullName} nav={ADMIN_NAV}>
      {children}
    </StaffShell>
  );
}
