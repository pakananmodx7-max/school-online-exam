"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { ExamScoreReport } from "@/lib/reports/types";
import { Badge } from "@/components/ui/badge";
import { SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { absentLabel, fmt, fmtOutOf, statusLabel } from "./format";
import { ScoreKindBadge } from "./score-kind-badge";

type StatusFilter = "" | "submitted" | "not_submitted" | "absent";

export function ExamStudentsTable({ report }: { report: ExamScoreReport }) {
  const { exam, students } = report;
  const [q, setQ] = useState("");
  const [room, setRoom] = useState("");
  const [status, setStatus] = useState<StatusFilter>("");
  const rooms = useMemo(() => [...new Set(students.map((s) => s.classroom))].sort((a, b) => a.localeCompare(b, "th")), [students]);
  // Server order (classroom, seat, code) is kept on purpose.
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return students.filter((s) => {
      if (room && s.classroom !== room) return false;
      if (status === "submitted" && s.status !== "submitted") return false;
      if (status === "not_submitted" && s.status === "submitted") return false;
      if (status === "absent" && s.status !== "not_started") return false;
      return !needle || s.full_name.toLowerCase().includes(needle) || s.student_code.toLowerCase().includes(needle);
    });
  }, [students, room, status, q]);

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField id="report-student-search" label="ค้นหาชื่อหรือรหัสนักเรียน" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField id="report-student-room" label="ห้องเรียน" value={room} onChange={(e) => setRoom(e.target.value)}>
          <option value="">ทุกห้อง</option>
          {rooms.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </SelectField>
        <SelectField id="report-student-status" label="สถานะ" value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)}>
          <option value="">ทั้งหมด</option>
          <option value="submitted">ส่งแล้ว</option>
          <option value="not_submitted">ยังไม่ส่ง</option>
          <option value="absent">ขาดสอบหรือยังไม่เข้าสอบ</option>
        </SelectField>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon="search" title="ไม่พบนักเรียนตามเงื่อนไขที่เลือก" description="ลองล้างคำค้นหาหรือเลือกสถานะอื่น" />
      ) : (
        <div className={tableWrap}>
          <table className={tableCls}>
            <caption className="sr-only">คะแนนรายบุคคล ({absentLabel(exam.exam_over)} หมายถึงยังไม่มีการเริ่มทำข้อสอบ)</caption>
            <thead className={theadCls}>
              <tr>
                {["ห้อง", "เลขที่", "รหัส", "ชื่อ", "สถานะ", "คะแนนปรนัย", "คะแนนอัตนัย", "คะแนนรวม", "ประเภทคะแนน"].map((h) => (
                  <th key={h} scope="col" className={thCls}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {rows.map((s) => {
                const st = statusLabel(s.status, exam.exam_over);
                const submitted = s.status === "submitted";
                return (
                  <tr key={s.student_id}>
                    <td data-label="ห้อง" className={`${tdCls} min-w-[6rem] break-words`}>{s.classroom}</td>
                    <td data-label="เลขที่" className={`${tdCls} tabular-nums`}>{s.seat_no ?? "—"}</td>
                    <td data-label="รหัส" className={`${tdCls} whitespace-nowrap tabular-nums`}>{s.student_code}</td>
                    <td data-label="ชื่อ" className={`${tdCls} min-w-[10rem] break-words font-medium`}>
                      <Link href={`/teacher/reports/students/${s.student_id}`} className="text-brand-700 hover:underline">{s.full_name}</Link>
                    </td>
                    <td data-label="สถานะ" className={tdCls}><Badge tone={st.tone}>{st.label}</Badge></td>
                    <td data-label="คะแนนปรนัย" className={`${tdCls} tabular-nums`}>{fmt(s.auto_score)}</td>
                    <td data-label="คะแนนอัตนัย" className={`${tdCls} tabular-nums`}>{fmt(s.essay_score)}</td>
                    <td data-label="คะแนนรวม" className={`${tdCls} whitespace-nowrap tabular-nums`}>{fmtOutOf(s.score, exam.total_points)}</td>
                    <td data-label="ประเภทคะแนน" className={tdCls}>{submitted ? <ScoreKindBadge isFinal={s.is_final} /> : null}</td>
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
