"use client";

import type { GradingState, GradingStudent } from "@/lib/exams/types";
import { Icon, type IconName } from "@/components/ui/icons";

const tiles: { key: GradingState; label: string; icon: IconName; cls: string; on: string }[] = [
  { key: "pending", label: "รอตรวจ", icon: "clipboard", cls: "bg-pending-50 text-pending-700", on: "border-pending-600" },
  { key: "partial", label: "ตรวจบางส่วน", icon: "book", cls: "bg-pending-50 text-pending-700", on: "border-pending-600" },
  { key: "done", label: "ตรวจครบ", icon: "check", cls: "bg-success-50 text-success-700", on: "border-success-600" },
  { key: "nothing_to_grade", label: "ไม่มีข้อที่ต้องตรวจ", icon: "info", cls: "bg-slate-100 text-slate-700", on: "border-slate-500" },
  { key: "not_submitted", label: "ยังไม่ส่ง", icon: "users", cls: "bg-slate-100 text-slate-700", on: "border-slate-500" },
];

export function ProgressTiles({
  students,
  active,
  onSelect,
}: {
  students: GradingStudent[];
  active: GradingState | "all";
  onSelect: (f: GradingState | "all") => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-5">
      {tiles.map((t) => {
        const pressed = active === t.key;
        const count = students.filter((s) => s.grading === t.key).length;
        return (
          <button
            key={t.key}
            type="button"
            aria-pressed={pressed}
            onClick={() => onSelect(pressed ? "all" : t.key)}
            className={`flex min-w-0 items-center gap-3 rounded-xl border-2 bg-surface p-3 text-left shadow-xs transition-colors hover:bg-slate-50 ${pressed ? t.on : "border-line"}`}
          >
            <span className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${t.cls}`}>
              <Icon name={t.icon} className="size-5" />
            </span>
            <span className="min-w-0">
              <span className="block break-words text-sm text-ink-muted">{t.label}</span>
              <span className="block text-2xl font-semibold tabular-nums text-ink">{count}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
