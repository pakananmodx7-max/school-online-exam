"use client";

import type { ExamScoreReport } from "@/lib/reports/types";
import { EXAM_STATUS, formatDateTime } from "@/lib/exams/labels";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/layout";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { ClassroomSummaryTable } from "./classroom-summary-table";
import { DownloadLinks } from "./download-links";
import { ExamStudentsTable } from "./exam-students-table";
import { ExamSummaryTiles } from "./exam-summary-tiles";
import { BackLink, ReportLoadFailure } from "./report-states";
import { useReport } from "./use-report";

export function ExamReportScreen({ examId }: { examId: string }) {
  const base = `/api/teacher/reports/exams/${examId}`;
  const { data, error, refreshing, reload } = useReport<ExamScoreReport>(base);

  if (!data) {
    if (error) {
      return (
        <ReportLoadFailure error={error} onRetry={() => void reload()} notFoundText="ไม่พบรายงานของข้อสอบนี้ หรือคุณไม่มีสิทธิ์ดูคะแนน" backHref="/teacher/reports" backLabel="← กลับไปรายงานคะแนน" />
      );
    }
    return <LoadingState />;
  }

  const { exam, summary, classrooms, students } = data;
  const st = EXAM_STATUS[exam.status as keyof typeof EXAM_STATUS];
  const schedule = `เปิดสอบ ${formatDateTime(exam.opens_at)} · ปิด ${formatDateTime(exam.closes_at)}${st ? ` · ${st.label}` : ""}`;

  return (
    <div className="space-y-6">
      <BackLink href="/teacher/reports">← กลับไปรายงานคะแนน</BackLink>
      <PageHeader
        title={`รายงานคะแนน: ${exam.title}`}
        description={`${exam.subject_code} ${exam.subject_name} · ${schedule}`}
        actions={
          <Button variant="secondary" size="sm" onClick={() => void reload()} busy={refreshing} busyLabel="รีเฟรช">
            รีเฟรช
          </Button>
        }
      />
      {error ? (
        <div className="rounded-lg border border-pending-200 bg-pending-50 px-4 py-3 text-sm text-pending-800" role="status">
          รีเฟรชข้อมูลไม่สำเร็จ ข้อมูลที่แสดงอาจไม่เป็นปัจจุบัน
        </div>
      ) : null}
      <DownloadLinks
        links={[
          { href: `${base}?format=xlsx`, label: "ดาวน์โหลด Excel (.xlsx)" },
          { href: `${base}?format=csv`, label: "ดาวน์โหลด CSV รายบุคคล" },
          { href: `${base}?format=csv&view=classrooms`, label: "ดาวน์โหลด CSV สรุปรายห้อง" },
        ]}
        note="ไฟล์มีเฉพาะชื่อ รหัส สถานะ และคะแนน ไม่มีข้อสอบหรือเฉลย"
      />
      <ExamSummaryTiles exam={exam} summary={summary} />

      <section aria-labelledby="room-summary" className="space-y-3">
        <h2 id="room-summary" className="text-lg font-semibold text-ink">สรุปรายห้อง</h2>
        {classrooms.length === 0 ? <EmptyState icon="classroom" title="ยังไม่มีห้องเรียนที่มีสิทธิ์สอบ" /> : <ClassroomSummaryTable report={data} />}
      </section>

      <section aria-labelledby="student-scores" className="space-y-3">
        <h2 id="student-scores" className="text-lg font-semibold text-ink">คะแนนรายบุคคล</h2>
        {students.length === 0 ? <EmptyState icon="users" title="ยังไม่มีนักเรียนที่มีสิทธิ์สอบ" /> : <ExamStudentsTable report={data} />}
      </section>
    </div>
  );
}
