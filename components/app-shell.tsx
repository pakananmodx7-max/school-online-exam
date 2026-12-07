import Link from "next/link";
import type { ReactNode } from "react";
import { LogoutButton } from "./logout-button";

export type NavItem = { href: string; label: string };

const ROLE_LABEL = { academic_admin: "ฝ่ายวิชาการ", teacher: "ครู", student: "นักเรียน" } as const;

export function AppShell({
  role,
  fullName,
  nav,
  children,
}: {
  role: keyof typeof ROLE_LABEL;
  fullName: string;
  nav: NavItem[];
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <span className="font-semibold">ระบบสอบออนไลน์</span>
          <nav aria-label="เมนูหลัก" className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-sm">
            {nav.map((item) => (
              <Link key={item.href} href={item.href} className="rounded px-1 py-0.5 text-slate-700 hover:text-blue-700">
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-3 text-sm">
            <span data-testid="current-user">
              {fullName} <span className="text-slate-500">({ROLE_LABEL[role]})</span>
            </span>
            <Link href="/change-password" className="text-slate-600 hover:text-blue-700">เปลี่ยนรหัสผ่าน</Link>
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
