"use client";

import { useState } from "react";
import { api, hardNavigate } from "@/lib/client/api";

export function LogoutButton() {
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
      className="rounded-md border border-slate-300 px-2 py-1 hover:bg-slate-50 disabled:opacity-60"
    >
      ออกจากระบบ
    </button>
  );
}
