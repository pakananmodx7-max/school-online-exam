"use client";

import { useMemo, useState } from "react";
import { ATTEMPT_STATUS } from "@/lib/exams/labels";
import type { ExamMonitor, MonitorStudent } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TextField, SelectField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import type { StatusFilter } from "./count-tiles";
import { countdown, relative } from "./time";

export type RowAction = "issue" | "history" | "reinstate" | "finalize" | "extend";

const ORDER: Record<string, number> = { locked: 0, suspended: 0, in_progress: 1, not_started: 2, submitted: 3, cancelled: 4 };

export function StudentsTable({
  monitor,
  now,
  offset,
  filter,
  issuingId,
  onAction,
}: {
  monitor: ExamMonitor;
  now: number;
  /** server time minus local time, ms */
  offset: number;
  filter: StatusFilter;
  issuingId: string | null;
  onAction: (a: RowAction, s: MonitorStudent) => void;
}) {
  const { exam } = monitor;
  const [q, setQ] = useState("");
  const [room, setRoom] = useState("");
  const rooms = useMemo(() => [...new Set(monitor.students.map((s) => s.classroom))].sort((a, b) => a.localeCompare(b, "th")), [monitor.students]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return monitor.students
      .filter(
        (s) =>
          (filter === "all" || s.status === filter) &&
          (!room || s.classroom === room) &&
          (!needle || s.full_name.toLowerCase().includes(needle) || s.student_code.toLowerCase().includes(needle)),
      )
      .sort(
        (a, b) =>
          (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) ||
          a.classroom.localeCompare(b.classroom, "th") ||
          a.student_code.localeCompare(b.student_code),
      );
  }, [monitor.students, filter, room, q]);

  const serverNow = now + offset;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id="monitor-search" label="ค้นหาชื่อหรือรหัสนักเรียน" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField id="monitor-room" label="ห้องเรียน" value={room} onChange={(e) => setRoom(e.target.value)}>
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
            <caption className="sr-only">รายชื่อนักเรียนที่มีสิทธิ์สอบและสถานะ</caption>
            <thead className={theadCls}>
              <tr>
                {["รหัส", "ชื่อ", "ห้อง", "สถานะ", "ตอบแล้ว", "เหตุการณ์", "ปลดล็อก", "เห็นล่าสุด", "เวลาที่เหลือ"].map((h) => (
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
                const st = ATTEMPT_STATUS[s.status];
                const seen = s.last_seen_at ? (serverNow - new Date(s.last_seen_at).getTime()) / 1000 : null;
                const silent = s.status === "in_progress" && seen !== null && seen > 60;
                const running = s.status === "in_progress" || s.status === "locked" || s.status === "suspended";
                const left = running && s.deadline_at ? (new Date(s.deadline_at).getTime() - serverNow) / 1000 : null;
                const canIssue = s.status === "locked" && exam.can_issue_codes;
                const adminOnlyNote = s.status === "locked" && !exam.can_issue_codes && exam.unlock_issuers === "admin_only";
                return (
                  <tr key={s.student_id}>
                    <td data-label="รหัส" className={`${tdCls} whitespace-nowrap tabular-nums`}>{s.student_code}</td>
                    <td data-label="ชื่อ" className={`${tdCls} min-w-0 break-words font-medium`}>{s.full_name}</td>
                    <td data-label="ห้อง" className={`${tdCls} break-words`}>{s.classroom}</td>
                    <td data-label="สถานะ" className={tdCls}>
                      <Badge tone={st?.tone ?? "neutral"}>{st?.label ?? s.status}</Badge>
                    </td>
                    <td data-label="ตอบแล้ว" className={`${tdCls} tabular-nums`}>
                      {s.attempt_id ? `${s.answered}/${exam.item_count}` : "—"}
                    </td>
                    <td data-label="เหตุการณ์" className={`${tdCls} tabular-nums`}>{s.attempt_id ? s.violations : "—"}</td>
                    <td data-label="ปลดล็อก" className={`${tdCls} tabular-nums`}>
                      {s.attempt_id ? `${s.unlocks_used}/${exam.max_unlocks}` : "—"}
                    </td>
                    <td data-label="เห็นล่าสุด" className={tdCls}>
                      {seen === null ? "—" : relative(seen)}
                      {silent ? <span className="ml-2 inline-block rounded bg-pending-50 px-1.5 text-xs font-medium text-pending-800">ขาดการติดต่อ</span> : null}
                    </td>
                    <td data-label="เวลาที่เหลือ" className={`${tdCls} tabular-nums`}>
                      {left === null ? "—" : left > 0 ? countdown(left) : "หมดเวลา"}
                    </td>
                    <td data-label="" className={tdCls}>
                      <div className="flex flex-wrap gap-2">
                        {canIssue ? (
                          <Button size="sm" icon="key" busy={issuingId === s.attempt_id} busyLabel="กำลังออกรหัส…" onClick={() => onAction("issue", s)}>
                            ออกรหัสปลดล็อก
                          </Button>
                        ) : null}
                        {adminOnlyNote ? (
                          <p className="text-xs text-ink-muted">ข้อสอบนี้กำหนดให้ฝ่ายวิชาการเป็นผู้ออกรหัส</p>
                        ) : null}
                        {s.attempt_id ? (
                          <Button size="sm" variant="secondary" icon="history" onClick={() => onAction("history", s)}>
                            ประวัติ
                          </Button>
                        ) : null}
                        {exam.is_admin && s.status === "suspended" ? (
                          <>
                            <Button size="sm" variant="secondary" onClick={() => onAction("reinstate", s)}>
                              คืนสถานะ
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => onAction("finalize", s)}>
                              รับคำตอบเป็นการส่ง
                            </Button>
                          </>
                        ) : null}
                        {exam.is_admin && running ? (
                          <Button size="sm" variant="secondary" onClick={() => onAction("extend", s)}>
                            เพิ่มเวลา
                          </Button>
                        ) : null}
                      </div>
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
