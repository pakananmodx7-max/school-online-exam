import Link from "next/link";
import type { ReactNode } from "react";
import { LogoutButton } from "@/components/logout-button";
import { Icon } from "@/components/ui/icons";

/**
 * Layout for students: one top bar, no sidebar. Students have very few places
 * to go, and the exam page itself replaces this shell entirely.
 */
export function StudentShell({
  fullName,
  studentCode,
  children,
}: {
  fullName: string;
  studentCode: string | null;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line bg-surface">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
          <Link href="/student" className="flex min-h-11 items-center gap-2 font-semibold">
            <span className="flex size-8 items-center justify-center rounded-lg bg-brand-700 text-white">
              <Icon name="clipboard" className="size-5" />
            </span>
            ระบบสอบออนไลน์
          </Link>
          <div className="flex min-w-0 items-center gap-1 sm:gap-2">
            <div className="min-w-0 text-right leading-tight" data-testid="current-user">
              <p className="max-w-[32vw] truncate text-sm font-medium sm:max-w-xs">{fullName}</p>
              {studentCode ? <p className="text-xs text-ink-muted">รหัส {studentCode}</p> : null}
            </div>
            <Link
              href="/change-password"
              aria-label="เปลี่ยนรหัสผ่าน"
              title="เปลี่ยนรหัสผ่าน"
              className="flex size-11 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Icon name="key" />
            </Link>
            <LogoutButton variant="compact" />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-4xl px-4 py-6 sm:px-6">{children}</main>
    </div>
  );
}
