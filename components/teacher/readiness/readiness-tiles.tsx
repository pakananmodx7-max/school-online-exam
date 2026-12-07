"use client";

import type { DeviceReadiness } from "@/lib/exams/types";
import { Icon, type IconName } from "@/components/ui/icons";

export type ReadinessFilter = "all" | "ready" | "needs_fix" | "not_checked";

const tiles: { key: ReadinessFilter; label: string; icon: IconName; cls: string; on: string }[] = [
  { key: "all", label: "นักเรียนทั้งหมด", icon: "users", cls: "bg-slate-100 text-slate-700", on: "border-slate-500" },
  { key: "ready", label: "พร้อม", icon: "check", cls: "bg-success-50 text-success-700", on: "border-success-600" },
  { key: "needs_fix", label: "ต้องแก้ไข", icon: "alert", cls: "bg-danger-50 text-danger-700", on: "border-danger-600" },
  { key: "not_checked", label: "ยังไม่ได้ตรวจ", icon: "clipboard", cls: "bg-pending-50 text-pending-700", on: "border-pending-600" },
];

export function ReadinessTiles({
  counts,
  active,
  onSelect,
}: {
  counts: DeviceReadiness["counts"];
  active: ReadinessFilter;
  onSelect: (f: ReadinessFilter) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => {
        const pressed = active === t.key;
        const n = t.key === "all" ? counts.assigned : counts[t.key];
        return (
          <button
            key={t.key}
            type="button"
            aria-pressed={pressed}
            onClick={() => onSelect(t.key === active ? "all" : t.key)}
            className={`flex min-w-0 items-center gap-3 rounded-xl border-2 bg-surface p-3 text-left shadow-xs transition-colors hover:bg-slate-50 ${pressed ? t.on : "border-line"}`}
          >
            <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${t.cls}`}>
              <Icon name={t.icon} className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="block break-words text-sm text-ink-muted">{t.label}</span>
              <span className="block text-2xl font-semibold tabular-nums text-ink">{n}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
