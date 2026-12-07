"use client";

import type { ExamMonitor } from "@/lib/exams/types";
import { Icon, type IconName } from "@/components/ui/icons";

export type StatusFilter = "all" | "not_started" | "in_progress" | "locked" | "suspended" | "submitted";

const tiles: { key: StatusFilter; label: string; icon: IconName; cls: string; on: string }[] = [
  { key: "all", label: "ผู้มีสิทธิ์สอบ", icon: "users", cls: "bg-slate-100 text-slate-700", on: "border-slate-500" },
  { key: "not_started", label: "ยังไม่เข้าสอบ", icon: "clipboard", cls: "bg-slate-100 text-slate-700", on: "border-slate-500" },
  { key: "in_progress", label: "กำลังสอบ", icon: "book", cls: "bg-brand-50 text-brand-700", on: "border-brand-600" },
  { key: "locked", label: "ถูกล็อก", icon: "key", cls: "bg-pending-50 text-pending-700", on: "border-pending-600" },
  { key: "suspended", label: "ถูกระงับ", icon: "alert", cls: "bg-danger-50 text-danger-700", on: "border-danger-600" },
  { key: "submitted", label: "ส่งแล้ว", icon: "check", cls: "bg-success-50 text-success-700", on: "border-success-600" },
];

export function countFor(counts: ExamMonitor["counts"], key: StatusFilter): number {
  return key === "all" ? counts.assigned : counts[key];
}

export function CountTiles({
  counts,
  active,
  onSelect,
}: {
  counts: ExamMonitor["counts"];
  active: StatusFilter;
  onSelect: (f: StatusFilter) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
      {tiles.map((t) => {
        const pressed = active === t.key;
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
              <span className="block text-2xl font-semibold tabular-nums text-ink">{countFor(counts, t.key)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
