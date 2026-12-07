import { EXAM_STATUS, formatDateTime } from "@/lib/exams/labels";
import type { ExamListItem, ExamMonitor } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { cardCls } from "@/components/ui/styles";

export type Phase = "open" | "upcoming" | "closed";
const PHASE_TH: Record<Phase, string> = { open: "เปิดสอบอยู่", upcoming: "ใกล้เปิดสอบ", closed: "ปิดการสอบแล้ววันนี้" };

const cells: { key: "not_started" | "in_progress" | "locked" | "suspended" | "submitted"; label: string; cls: string; hot?: string }[] = [
  { key: "not_started", label: "ยังไม่เข้าสอบ", cls: "text-ink" },
  { key: "in_progress", label: "กำลังสอบ", cls: "text-brand-700" },
  { key: "locked", label: "ถูกล็อก", cls: "text-pending-700", hot: "border-pending-300 bg-pending-50" },
  { key: "suspended", label: "ถูกระงับ", cls: "text-danger-700", hot: "border-danger-300 bg-danger-50" },
  { key: "submitted", label: "ส่งแล้ว", cls: "text-success-700" },
];

export function ExamControlCard({ exam, phase, counts, failed }: { exam: ExamListItem; phase: Phase; counts?: ExamMonitor["counts"]; failed: boolean }) {
  const st = EXAM_STATUS[exam.status];
  const alert = counts && (counts.locked > 0 || counts.suspended > 0);
  return (
    <article className={`${cardCls} ${alert ? "border-pending-400" : ""}`} aria-label={exam.title}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="break-words text-lg font-semibold">{exam.title}</h2>
          <p className="break-words text-sm text-ink-muted">
            {exam.subject ? `${exam.subject.code} ${exam.subject.name}` : "—"} · ครู {exam.created_by_name ?? "—"}
          </p>
          <p className="text-sm text-ink-muted">
            {formatDateTime(exam.opens_at)} – {formatDateTime(exam.closes_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge tone={phase === "open" ? "info" : "neutral"}>{PHASE_TH[phase]}</Badge>
          {exam.status !== "approved" ? <Badge tone={st.tone}>{st.label}</Badge> : null}
        </div>
      </div>
      {counts ? (
        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-line px-3 py-2">
            <dt className="text-xs text-ink-muted">ผู้มีสิทธิ์สอบ</dt>
            <dd className="text-xl font-semibold tabular-nums">{counts.assigned}</dd>
          </div>
          {cells.map((c) => (
            <div key={c.key} className={`rounded-lg border px-3 py-2 ${c.hot && counts[c.key] > 0 ? c.hot : "border-line"}`}>
              <dt className="text-xs text-ink-muted">{c.label}</dt>
              <dd className={`tabular-nums ${c.cls} ${c.hot && counts[c.key] > 0 ? "text-2xl font-bold" : "text-xl font-semibold"}`}>{counts[c.key]}</dd>
            </div>
          ))}
        </dl>
      ) : phase === "upcoming" ? null : (
        <p className="mt-3 text-sm text-ink-muted" role="status">{failed ? "โหลดจำนวนนักเรียนไม่ได้" : "กำลังโหลดจำนวนนักเรียน…"}</p>
      )}
      <div className="mt-4">
        <LinkButton href={`/teacher/exams/${exam.id}/monitor`}>เปิดหน้าควบคุม</LinkButton>
      </div>
    </article>
  );
}
