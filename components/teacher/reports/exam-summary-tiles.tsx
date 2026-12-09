import type { ReportExamHead, ReportSummary } from "@/lib/reports/types";
import { Alert } from "@/components/ui/states";
import { StatTile } from "@/components/ui/layout";
import { absentLabel, fmt, fmtOutOf } from "./format";

export function ExamSummaryTiles({ exam, summary }: { exam: ReportExamHead; summary: ReportSummary }) {
  return (
    <div className="space-y-3">
      {summary.provisional_count > 0 ? (
        <Alert tone="pending">มีคะแนนชั่วคราว {summary.provisional_count} คน เพราะข้อสอบอัตนัยยังตรวจไม่ครบ ค่าเฉลี่ยอาจเปลี่ยน</Alert>
      ) : null}
      {!exam.exam_over ? <Alert tone="info">การสอบยังไม่สิ้นสุด ตัวเลขอาจเปลี่ยน</Alert> : null}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="นักเรียนทั้งหมด" value={summary.assigned} icon="users" />
        <StatTile label="เข้าสอบ" value={summary.attended} icon="check" tone="success" />
        <StatTile label={absentLabel(exam.exam_over)} value={summary.absent} icon="alert" tone="pending" />
        <StatTile label="ส่งแล้ว" value={summary.submitted} icon="clipboard" tone="success" />
        <StatTile label="คะแนนเฉลี่ย" value={fmtOutOf(summary.average, exam.total_points)} icon="book" />
        <StatTile label="คะแนนสูงสุด" value={fmtOutOf(summary.highest, exam.total_points)} icon="book" />
        <StatTile label="คะแนนต่ำสุด" value={fmtOutOf(summary.lowest, exam.total_points)} icon="book" />
      </div>
      <p className="text-sm text-ink-muted">
        เฉลี่ยปรนัย {fmt(summary.auto_average)} / {fmt(exam.auto_points)} · เฉลี่ยอัตนัย {fmt(summary.essay_average)} / {fmt(exam.essay_points)}
      </p>
    </div>
  );
}
