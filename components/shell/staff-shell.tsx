"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { LogoutButton } from "@/components/logout-button";
import { Icon } from "@/components/ui/icons";
import { ToastProvider } from "@/components/ui/toast";
import { activeHref, type NavGroup } from "./nav";

const ROLE_LABEL = { academic_admin: "ฝ่ายวิชาการ", teacher: "ครู" } as const;

/**
 * Layout for Academic Admin and Teacher.
 *   lg and up : fixed sidebar on the left
 *   below lg  : top bar with a menu button; the same sidebar slides in as a drawer
 */
export function StaffShell({
  role,
  fullName,
  nav,
  children,
}: {
  role: keyof typeof ROLE_LABEL;
  fullName: string;
  nav: NavGroup[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const active = activeHref(nav, pathname);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <ToastProvider>
      <div className="min-h-screen lg:pl-64">
        {/* Top bar (small screens) */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="เปิดเมนู"
            aria-expanded={open}
            aria-controls="staff-sidebar"
            className="-ml-2 flex size-11 items-center justify-center rounded-lg text-ink hover:bg-slate-100"
          >
            <Icon name="menu" className="size-6" />
          </button>
          <span className="font-semibold">ระบบสอบออนไลน์</span>
        </header>

        {/* Backdrop */}
        {open ? (
          <div className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />
        ) : null}

        <aside
          id="staff-sidebar"
          className={`fixed inset-y-0 left-0 z-50 flex w-64 max-w-[85vw] flex-col border-r border-line bg-surface transition-transform lg:visible lg:translate-x-0 ${
            open ? "visible translate-x-0" : "invisible -translate-x-full"
          }`}
        >
          <div className="flex h-14 items-center justify-between gap-2 border-b border-line px-4">
            <span className="flex items-center gap-2 font-semibold">
              <span className="flex size-8 items-center justify-center rounded-lg bg-brand-700 text-white">
                <Icon name="clipboard" className="size-5" />
              </span>
              ระบบสอบออนไลน์
            </span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="ปิดเมนู"
              className="flex size-10 items-center justify-center rounded-lg hover:bg-slate-100 lg:hidden"
            >
              <Icon name="close" />
            </button>
          </div>

          <nav aria-label="เมนูหลัก" className="flex-1 overflow-y-auto px-3 py-4">
            {nav.map((group, index) => (
              <div key={group.title ?? index} className={index > 0 ? "mt-5" : ""}>
                {group.title ? (
                  <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{group.title}</p>
                ) : null}
                <ul className="space-y-1">
                  {group.items.map((item) => {
                    const isActive = item.href === active;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          onClick={() => setOpen(false)}
                          aria-current={isActive ? "page" : undefined}
                          className={`flex min-h-11 items-center gap-3 rounded-lg px-3 text-[0.95rem] ${
                            isActive ? "bg-brand-50 font-semibold text-brand-800" : "text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          <Icon name={item.icon} className={isActive ? "size-5 text-brand-700" : "size-5 text-slate-500"} />
                          <span className="min-w-0">{item.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className="border-t border-line p-3">
            <div className="px-2 pb-2" data-testid="current-user">
              <p className="truncate font-medium text-ink">{fullName}</p>
              <p className="text-sm text-ink-muted">{ROLE_LABEL[role]}</p>
            </div>
            <Link
              href="/change-password"
              className="flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm text-slate-700 hover:bg-slate-100"
            >
              <Icon name="key" className="size-5 text-slate-500" />
              เปลี่ยนรหัสผ่าน
            </Link>
            <LogoutButton variant="sidebar" />
          </div>
        </aside>

        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </ToastProvider>
  );
}
