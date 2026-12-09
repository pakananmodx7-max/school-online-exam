"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ReportIndex } from "@/lib/reports/types";
import { EXAM_STATUS, formatDateTime } from "@/lib/exams/labels";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/layout";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { ReportLoadFailure } from "./report-states";
import { useReport } from "./use-report";

const linkCls = "inline-flex min-h-9 items-center font-medium text-brand-700 hover:underline";

export function ReportIndexScreen() {
  const { data, error, refreshing, reload } = useReport<ReportIndex>("/api/teacher/reports");
  const [q, setQ] = useState("");

  const exams = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.exams ?? []).filter(
      (e) => !needle || `${e.title} ${e.subject_code} ${e.subject_name}`.toLowerCase().includes(needle),
    );
  }, [data, q]);

  if (!data) {
    if (error) return <ReportLoadFailure error={error} onRetry={() => void reload()} notFoundText={error.text} backHref="/teacher" backLabel="← กลับหน้าหลัก" />;
    return <LoadingState />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="รายงานคะแนน"
        description="ดูคะแนนของข้อสอบที่อนุมัติหรือปิดการสอบแล้ว ซึ่งคุณเป็นเจ้าของหรือเป็นผู้ตรวจ"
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

      <section aria-labelledby="by-exam" className="space-y-3">
        <h2 id="by-exam" className="text-lg font-semibold text-ink">รายงานตามข้อสอบ</h2>
        {data.exams.length === 0 ? (
          <EmptyState icon="clipboard" title="ยังไม่มีข้อสอบที่ดูรายงานได้" description="รายงานมีเฉพาะข้อสอบที่อนุมัติหรือปิดการสอบแล้ว ซึ่งคุณเป็นเจ้าของหรือเป็นผู้ตรวจ" />
        ) : (
          <>
            <TextField id="report-search" label="ค้นหาข้อสอบหรือรายวิชา" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
            {exams.length === 0 ? (
              <EmptyState icon="search" title="ไม่พบข้อสอบตามคำค้นหา" description="ลองล้างคำค้นหา" />
            ) : (
              <div className={tableWrap}>
                <table className={tableCls}>
                  <caption className="sr-only">รายการข้อสอบที่เปิดรายงานคะแนนได้</caption>
                  <thead className={theadCls}>
                    <tr>
                      {["ข้อสอบ", "รายวิชา", "เปิดสอบ", "สถานะ"].map((h) => (
                        <th key={h} scope="col" className={thCls}>{h}</th>
                      ))}
                      <th scope="col" className={thCls}><span className="sr-only">การดำเนินการ</span></th>
                    </tr>
                  </thead>
                  <tbody className={tbodyCls}>
                    {exams.map((e) => {
                      const st = EXAM_STATUS[e.status as keyof typeof EXAM_STATUS];
                      return (
                        <tr key={e.id}>
                          <td data-label="ข้อสอบ" className={`${tdCls} min-w-[10rem] break-words font-medium`}>{e.title}</td>
                          <td data-label="รายวิชา" className={`${tdCls} min-w-[8rem] break-words`}>{e.subject_code} {e.subject_name}</td>
                          <td data-label="เปิดสอบ" className={tdCls}>{formatDateTime(e.opens_at)}</td>
                          <td data-label="สถานะ" className={tdCls}>{st ? <Badge tone={st.tone}>{st.label}</Badge> : e.status}</td>
                          <td data-label="" className={tdCls}>
                            <Link href={`/teacher/reports/exams/${e.id}`} className={linkCls}>เปิดรายงาน</Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      <section aria-labelledby="by-subject" className="space-y-3">
        <h2 id="by-subject" className="text-lg font-semibold text-ink">รายงานตามรายวิชา</h2>
        {data.subjects.length === 0 ? (
          <EmptyState icon="book" title="ยังไม่มีรายวิชาที่ดูรายงานได้" />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-line bg-surface">
            {data.subjects.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3">
                <div className="min-w-0">
                  <p className="break-words font-medium text-ink">{s.code} {s.name}</p>
                  <p className="text-sm text-ink-muted">{s.exam_count.toLocaleString("th-TH")} ข้อสอบ</p>
                </div>
                <Link href={`/teacher/reports/subjects/${s.id}`} className={linkCls}>
                  เปิดรายงานรายวิชา
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
