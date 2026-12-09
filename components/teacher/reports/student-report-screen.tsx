"use client";

import Link from "next/link";
import type { StudentScoreReport } from "@/lib/reports/types";
import { formatDateTime } from "@/lib/exams/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/layout";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { DownloadLinks } from "./download-links";
import { fmt, fmtOutOf, statusLabel } from "./format";
import { BackLink, ReportLoadFailure } from "./report-states";
import { ScoreKindBadge } from "./score-kind-badge";
import { useReport } from "./use-report";

const HEADS = ["รายวิชา", "ข้อสอบ", "เปิดสอบ", "สถานะ", "คะแนนปรนัย", "คะแนนอัตนัย", "คะแนนรวม", "ประเภทคะแนน"];

export function StudentReportScreen({ studentId }: { studentId: string }) {
  const base = `/api/teacher/reports/students/${studentId}`;
  const { data, error, refreshing, reload } = useReport<StudentScoreReport>(base);

  if (!data) {
    if (error) {
      return (
        <ReportLoadFailure error={error} onRetry={() => void reload()} notFoundText="ไม่พบรายงานของนักเรียนคนนี้ หรือคุณไม่มีสิทธิ์ดูคะแนน" backHref="/teacher/reports" backLabel="← กลับไปรายงานคะแนน" />
      );
    }
    return <LoadingState />;
  }

  const { student, exams } = data;
  const room = student.classrooms[0];
  return (
    <div className="space-y-6">
      <BackLink href="/teacher/reports">← กลับไปรายงานคะแนน</BackLink>
      <PageHeader
        title={`รายงานรายบุคคล: ${student.full_name}`}
        description={room ? `รหัส ${student.student_code} · ห้อง ${room.classroom} · เลขที่ ${room.seat_no ?? "—"}` : `รหัส ${student.student_code}`}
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
          { href: `${base}?format=csv`, label: "ดาวน์โหลด CSV" },
        ]}
        note="ไฟล์มีเฉพาะชื่อ รหัส สถานะ และคะแนน ไม่มีข้อสอบหรือเฉลย"
      />
      {exams.length === 0 ? (
        <EmptyState icon="clipboard" title="ยังไม่มีข้อสอบของนักเรียนคนนี้ที่คุณดูคะแนนได้" />
      ) : (
        <div className={tableWrap}>
          <table className={tableCls}>
            <caption className="sr-only">คะแนนรายข้อสอบของนักเรียน</caption>
            <thead className={theadCls}>
              <tr>
                {HEADS.map((h) => (
                  <th key={h} scope="col" className={thCls}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {exams.map((e) => {
                const st = statusLabel(e.attempt_status, e.exam_over);
                return (
                  <tr key={e.id}>
                    <td data-label="รายวิชา" className={`${tdCls} min-w-[8rem] break-words`}>{e.subject_code} {e.subject_name}</td>
                    <td data-label="ข้อสอบ" className={`${tdCls} min-w-[10rem] break-words font-medium`}>
                      <Link href={`/teacher/reports/exams/${e.id}`} className="text-brand-700 hover:underline">{e.title}</Link>
                    </td>
                    <td data-label="เปิดสอบ" className={tdCls}>{formatDateTime(e.opens_at)}</td>
                    <td data-label="สถานะ" className={tdCls}><Badge tone={st.tone}>{st.label}</Badge></td>
                    <td data-label="คะแนนปรนัย" className={`${tdCls} tabular-nums`}>{fmt(e.auto_score)}</td>
                    <td data-label="คะแนนอัตนัย" className={`${tdCls} tabular-nums`}>{fmt(e.essay_score)}</td>
                    <td data-label="คะแนนรวม" className={`${tdCls} whitespace-nowrap tabular-nums`}>{fmtOutOf(e.score, e.total_points)}</td>
                    <td data-label="ประเภทคะแนน" className={tdCls}>{e.attempt_status === "submitted" ? <ScoreKindBadge isFinal={e.is_final} /> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
