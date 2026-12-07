"use client";

import { useState } from "react";
import { Icon } from "@/components/ui/icons";
import { api, hardNavigate } from "@/lib/client/api";

const styles = {
  sidebar: "flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm text-slate-700 hover:bg-slate-100",
  compact:
    "flex min-h-11 items-center gap-2 rounded-lg border border-slate-300 bg-surface px-3 text-sm font-medium hover:bg-slate-50",
} as const;

export function LogoutButton({ variant = "compact" }: { variant?: keyof typeof styles }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await api("/api/auth/logout", { method: "POST" });
        hardNavigate("/login");
      }}
      className={`${styles[variant]} disabled:opacity-60`}
    >
      <Icon name="logout" className="size-5 text-slate-500" />
      <span className="whitespace-nowrap">ออกจากระบบ</span>
    </button>
  );
}
