"use client";

import Link from "next/link";
import type { SubjectScoreReport } from "@/lib/reports/types";
import { formatDateTime } from "@/lib/exams/labels";
import { Button } from "@/components/ui/button";
import { PageHeader, StatTile } from "@/components/ui/layout";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { DownloadLinks } from "./download-links";
import { fmt } from "./format";
import { BackLink, ReportLoadFailure } from "./report-states";
import { useReport } from "./use-report";

const HEADS = ["ข้อสอบ", "เปิดสอบ", "คะแนนเต็ม", "นักเรียน", "เข้าสอบ", "ขาดสอบ/ยังไม่เข้าสอบ", "ส่งแล้ว", "เฉลี่ย", "สูงสุด", "ต่ำสุด", "คะแนนชั่วคราว (คน)"];

export function SubjectReportScreen({ subjectId }: { subjectId: string }) {
  const base = `/api/teacher/reports/subjects/${subjectId}`;
  const { data, error, refreshing, reload } = useReport<SubjectScoreReport>(base);

  if (!data) {
    if (error) {
      return (
        <ReportLoadFailure error={error} onRetry={() => void reload()} notFoundText="ไม่พบรายงานของรายวิชานี้ หรือคุณไม่มีสิทธิ์ดูคะแนน" backHref="/teacher/reports" backLabel="← กลับไปรายงานคะแนน" />
      );
    }
    return <LoadingState />;
  }

  const { subject, exams, totals } = data;
  return (
    <div className="space-y-6">
      <BackLink href="/teacher/reports">← กลับไปรายงานคะแนน</BackLink>
      <PageHeader
        title={`รายงานรายวิชา: ${subject.code} ${subject.name}`}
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatTile label="ข้อสอบ" value={totals.exams} icon="clipboard" />
        <StatTile label="นักเรียน (รวมทุกข้อสอบ)" value={totals.assigned} icon="users" />
        <StatTile label="เข้าสอบ" value={totals.attended} icon="check" tone="success" />
        <StatTile label="ขาดสอบ/ยังไม่เข้าสอบ" value={totals.absent} icon="alert" tone="pending" />
        <StatTile label="ส่งแล้ว" value={totals.submitted} icon="check" tone="success" />
      </div>
      <p className="text-sm text-ink-muted">ค่าเฉลี่ย สูงสุด และต่ำสุดคิดแยกตามข้อสอบ เพราะแต่ละข้อสอบมีคะแนนเต็มไม่เท่ากัน</p>

      {exams.length === 0 ? (
        <EmptyState icon="clipboard" title="ยังไม่มีข้อสอบของรายวิชานี้ที่คุณดูคะแนนได้" />
      ) : (
        <div className={tableWrap}>
          <table className={tableCls}>
            <caption className="sr-only">คะแนนรายข้อสอบของรายวิชา</caption>
            <thead className={theadCls}>
              <tr>
                {HEADS.map((h) => (
                  <th key={h} scope="col" className={thCls}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {exams.map((e) => {
                const cells = [fmt(e.total_points), e.assigned, e.attended, e.absent, e.submitted, fmt(e.average), fmt(e.highest), fmt(e.lowest), e.provisional_count];
                return (
                  <tr key={e.id}>
                    <td data-label="ข้อสอบ" className={`${tdCls} min-w-[10rem] break-words font-medium`}>
                      <Link href={`/teacher/reports/exams/${e.id}`} className="text-brand-700 hover:underline">{e.title}</Link>
                      {!e.exam_over ? <span className="block text-xs font-normal text-ink-muted">การสอบยังไม่สิ้นสุด</span> : null}
                    </td>
                    <td data-label="เปิดสอบ" className={tdCls}>{formatDateTime(e.opens_at)}</td>
                    {cells.map((v, i) => (
                      <td key={i} data-label={HEADS[i + 2]} className={`${tdCls} tabular-nums`}>{v}</td>
                    ))}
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
