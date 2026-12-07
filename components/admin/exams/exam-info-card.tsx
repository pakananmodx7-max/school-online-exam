import { Card } from "@/components/ui/layout";
import { formatDateTime } from "@/lib/exams/labels";
import type { ExamDetail } from "@/lib/exams/types";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd className="break-words font-medium">{children}</dd>
    </div>
  );
}

export function ExamInfoCard({ exam }: { exam: ExamDetail }) {
  const visibility = exam.result_visibility === "per_item" ? "แสดงคะแนนรายข้อและเฉลยหลังประกาศผล" : "แสดงเฉพาะคะแนนรวมหลังประกาศผล";
  return (
    <Card title="รายละเอียด">
      <dl className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-sm text-ink-muted">คำชี้แจง</dt>
          <dd className="whitespace-pre-wrap break-words">{exam.instructions?.trim() || "ไม่มีคำชี้แจง"}</dd>
        </div>
        <Row label="เปิดสอบ">{formatDateTime(exam.opens_at)}</Row>
        <Row label="ปิดสอบ">{formatDateTime(exam.closes_at)}</Row>
        <Row label="เวลาทำข้อสอบ">{exam.duration_minutes ? `${exam.duration_minutes} นาที` : "—"}</Row>
        <Row label="ห้องเรียน">{exam.classrooms.length ? exam.classrooms.map((c) => c.name).join(", ") : "ยังไม่ได้เลือก"}</Row>
        <Row label="การสลับข้อสอบ">
          {exam.shuffle_questions ? "สลับลำดับข้อ" : "ไม่สลับลำดับข้อ"} · {exam.shuffle_options ? "สลับลำดับตัวเลือก" : "ไม่สลับตัวเลือก"}
        </Row>
        <Row label="การแสดงผลคะแนน">
          {visibility}
          {exam.results_release_at ? ` (กำหนดประกาศ ${formatDateTime(exam.results_release_at)})` : " (ครูประกาศผลเอง)"}
        </Row>
      </dl>
    </Card>
  );
}
