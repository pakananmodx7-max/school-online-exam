"use client";

import { useMemo, useState } from "react";
import type { GradingState, GradingStudent } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { fmt, GRADING_LABEL } from "./format";

export function GradingTable({
  students,
  filter,
  totalPoints,
  canGrade,
  onOpen,
}: {
  students: GradingStudent[];
  filter: GradingState | "all";
  totalPoints: number;
  canGrade: boolean;
  onOpen: (s: GradingStudent) => void;
}) {
  const [q, setQ] = useState("");
  const [room, setRoom] = useState("");
  const rooms = useMemo(() => [...new Set(students.map((s) => s.classroom))].sort((a, b) => a.localeCompare(b, "th")), [students]);
  // Server order (classroom, seat, code) is kept on purpose.
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return students.filter(
      (s) =>
        (filter === "all" || s.grading === filter) &&
        (!room || s.classroom === room) &&
        (!needle || s.full_name.toLowerCase().includes(needle) || s.student_code.toLowerCase().includes(needle)),
    );
  }, [students, filter, room, q]);

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id="grading-search" label="ค้นหาชื่อหรือรหัสนักเรียน" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField id="grading-room" label="ห้องเรียน" value={room} onChange={(e) => setRoom(e.target.value)}>
          <option value="">ทุกห้อง</option>
          {rooms.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </SelectField>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon="search" title="ไม่พบนักเรียนตามเงื่อนไขที่เลือก" description="ลองล้างคำค้นหาหรือเลือกสถานะอื่น" />
      ) : (
        <div className={tableWrap}>
          <table className={tableCls}>
            <caption className="sr-only">รายชื่อนักเรียนและสถานะการตรวจข้อสอบ</caption>
            <thead className={theadCls}>
              <tr>
                {["ห้อง", "เลขที่", "รหัส", "ชื่อ", "สถานะการตรวจ", "ตรวจแล้ว", "คะแนนปรนัย", "คะแนนอัตนัย", `คะแนนรวม (เต็ม ${fmt(totalPoints)})`].map((h) => (
                  <th key={h} scope="col" className={thCls}>
                    {h}
                  </th>
                ))}
                <th scope="col" className={thCls}>
                  <span className="sr-only">การดำเนินการ</span>
                </th>
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {rows.map((s) => {
                const g = GRADING_LABEL[s.grading];
                const submitted = s.grading !== "not_submitted";
                const hasEssay = s.grading === "pending" || s.grading === "partial" || s.grading === "done";
                const action = canGrade && s.attempt_id ? (s.grading === "done" ? "ดูหรือแก้คะแนน" : s.grading === "pending" || s.grading === "partial" ? "ตรวจ" : null) : null;
                return (
                  <tr key={s.student_id}>
                    <td data-label="ห้อง" className={`${tdCls} break-words`}>{s.classroom}</td>
                    <td data-label="เลขที่" className={`${tdCls} tabular-nums`}>{s.seat_no ?? "—"}</td>
                    <td data-label="รหัส" className={`${tdCls} whitespace-nowrap tabular-nums`}>{s.student_code}</td>
                    <td data-label="ชื่อ" className={`${tdCls} min-w-0 break-words font-medium`}>{s.full_name}</td>
                    <td data-label="สถานะการตรวจ" className={tdCls}>
                      <Badge tone={g.tone}>{g.label}</Badge>
                    </td>
                    <td data-label="ตรวจแล้ว" className={`${tdCls} tabular-nums`}>{hasEssay ? `${s.essay_graded}/${s.essay_answered}` : "—"}</td>
                    <td data-label="คะแนนปรนัย" className={`${tdCls} tabular-nums`}>{submitted ? fmt(s.auto_score) : "—"}</td>
                    <td data-label="คะแนนอัตนัย" className={`${tdCls} tabular-nums`}>
                      {hasEssay ? (
                        <>
                          {fmt(s.essay_score ?? 0)}
                          {!s.is_final ? <span className="block text-xs text-ink-muted">เฉพาะข้อที่ตรวจแล้ว</span> : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td data-label="คะแนนรวม" className={`${tdCls} tabular-nums`}>
                      {submitted && s.total_score !== null ? (
                        <>
                          <span className="font-semibold">{fmt(s.total_score)}</span> / {fmt(totalPoints)}
                          <span className="block text-xs text-ink-muted">{s.is_final ? "สุดท้าย" : "ชั่วคราว"}</span>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td data-label="" className={tdCls}>
                      {action ? (
                        <Button size="sm" variant={s.grading === "done" ? "secondary" : "primary"} onClick={() => onOpen(s)}>
                          {action}
                        </Button>
                      ) : null}
                    </td>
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
