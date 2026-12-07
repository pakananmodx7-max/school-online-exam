"use client";

import { useMemo, useState } from "react";
import { formatDateTime } from "@/lib/exams/labels";
import type { DeviceReadiness, ReadinessStudent } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { TextField, SelectField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import type { ReadinessFilter } from "./readiness-tiles";

const STATE = {
  ready: { tone: "success", label: "พร้อม" },
  needs_fix: { tone: "danger", label: "ต้องแก้ไข" },
  not_checked: { tone: "pending", label: "ยังไม่ได้ตรวจ" },
} as const;

const DEVICE = { desktop: "คอมพิวเตอร์", tablet: "แท็บเล็ต", phone: "โทรศัพท์", unknown: "ไม่ทราบ" } as const;

function problems(s: ReadinessStudent): string[] {
  const c = s.check;
  if (!c) return [];
  const out: string[] = [];
  if (c.device_type === "phone") out.push("ใช้โทรศัพท์ (ไม่รองรับการสอบ)");
  if (!c.visibility_ok) out.push("ตรวจการออกจากหน้าสอบไม่ได้");
  if (!c.storage_ok) out.push("เก็บคำตอบในเครื่องไม่ได้");
  if (!c.connection_ok) out.push("เชื่อมต่อระบบไม่ได้");
  return out;
}

export function ReadinessTable({ data, filter }: { data: DeviceReadiness; filter: ReadinessFilter }) {
  const { exam } = data;
  const [q, setQ] = useState("");
  const [room, setRoom] = useState("");
  const rooms = useMemo(() => [...new Set(data.students.map((s) => s.classroom))].sort((a, b) => a.localeCompare(b, "th")), [data.students]);
  // Server order (classroom, seat number, code) is kept.
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return data.students.filter(
      (s) =>
        (filter === "all" || s.state === filter) &&
        (!room || s.classroom === room) &&
        (!needle || s.full_name.toLowerCase().includes(needle) || s.student_code.toLowerCase().includes(needle)),
    );
  }, [data.students, filter, room, q]);

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id="readiness-search" label="ค้นหาชื่อหรือรหัสนักเรียน" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
        <SelectField id="readiness-room" label="ห้องเรียน" value={room} onChange={(e) => setRoom(e.target.value)}>
          <option value="">ทุกห้อง</option>
          {rooms.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </SelectField>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon="search" title="ไม่พบนักเรียนตามเงื่อนไขที่เลือก" description="ลองล้างคำค้นหา เลือกห้องอื่น หรือเลือกสถานะอื่น" />
      ) : (
        <div className={tableWrap}>
          <table className={tableCls}>
            <caption className="sr-only">ผลตรวจความพร้อมของอุปกรณ์ของนักเรียนแต่ละคน</caption>
            <thead className={theadCls}>
              <tr>
                {["ห้อง", "เลขที่", "รหัส", "ชื่อ", "สถานะ", "อุปกรณ์", "เบราว์เซอร์", "ระบบปฏิบัติการ", "เต็มจอ", "การเชื่อมต่อ", "ตรวจเมื่อ"].map((h) => (
                  <th key={h} scope="col" className={thCls}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {rows.map((s) => {
                const st = STATE[s.state];
                const c = s.check;
                const bad = s.state === "needs_fix" ? problems(s) : [];
                const fsNote = exam.require_fullscreen && c && !c.fullscreen_ok && bad.length === 0;
                return (
                  <tr key={s.student_id}>
                    <td data-label="ห้อง" className={`${tdCls} min-w-[6rem] break-words`}>{s.classroom}</td>
                    <td data-label="เลขที่" className={`${tdCls} tabular-nums`}>{s.seat_no ?? "—"}</td>
                    <td data-label="รหัส" className={`${tdCls} whitespace-nowrap tabular-nums`}>{s.student_code}</td>
                    <td data-label="ชื่อ" className={`${tdCls} min-w-[10rem] break-words font-medium`}>{s.full_name}</td>
                    <td data-label="สถานะ" className={`${tdCls} min-w-0`}>
                      <Badge tone={st.tone}>{st.label}</Badge>
                      {bad.length > 0 ? (
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-danger-700">
                          {bad.map((b) => (
                            <li key={b} className="break-words">{b}</li>
                          ))}
                        </ul>
                      ) : null}
                      {fsNote ? <p className="mt-1 break-words text-xs text-ink-muted">ไม่รองรับเต็มจอ (ระบบจะตรวจการออกจากหน้าสอบแทน)</p> : null}
                    </td>
                    <td data-label="อุปกรณ์" className={tdCls}>{c ? DEVICE[c.device_type] : "—"}</td>
                    <td data-label="เบราว์เซอร์" className={`${tdCls} break-words`}>{c ? (c.browser ?? "—") : "—"}</td>
                    <td data-label="ระบบปฏิบัติการ" className={`${tdCls} break-words`}>{c ? (c.os ?? "—") : "—"}</td>
                    <td data-label="เต็มจอ" className={tdCls}>{c ? (c.fullscreen_ok ? "รองรับ" : "ไม่รองรับ") : "—"}</td>
                    <td data-label="การเชื่อมต่อ" className={tdCls}>
                      {c ? (c.connection_ok ? `ผ่าน${c.latency_ms !== null ? ` · ${c.latency_ms} ms` : ""}` : "ไม่ผ่าน") : "—"}
                    </td>
                    <td data-label="ตรวจเมื่อ" className={tdCls}>
                      {c ? (
                        <>
                          {formatDateTime(c.checked_at)}
                          {!c.for_this_exam ? <span className="block text-xs text-ink-muted">ตรวจจากหน้าตรวจอุปกรณ์</span> : null}
                        </>
                      ) : (
                        "—"
                      )}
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
