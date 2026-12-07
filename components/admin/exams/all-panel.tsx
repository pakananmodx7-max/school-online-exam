"use client";

import { badgeTone } from "./exam-time";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { SelectField, TextField } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { EXAM_STATUS, formatDateTime } from "@/lib/exams/labels";
import type { ExamListItem, ExamStatus } from "@/lib/exams/types";
import { ReviewLink } from "./review-link";

export function AllPanel({ items }: { items: ExamListItem[] }) {
  const [status, setStatus] = useState<ExamStatus | "">("");
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const visible = items.filter((e) => {
    if (status && e.status !== status) return false;
    if (!needle) return true;
    return [e.title, e.created_by_name ?? "", e.subject?.name ?? "", e.subject?.code ?? ""].some((s) => s.toLowerCase().includes(needle));
  });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id="exam-search" label="ค้นหา" type="search" placeholder="ชื่อข้อสอบ ครู หรือรายวิชา" value={search} onChange={(e) => setSearch(e.target.value)} />
        <SelectField id="exam-status" label="สถานะ" value={status} onChange={(e) => setStatus(e.target.value as ExamStatus | "")}>
          <option value="">ทุกสถานะ</option>
          {(Object.keys(EXAM_STATUS) as ExamStatus[]).map((s) => (
            <option key={s} value={s}>{EXAM_STATUS[s].label}</option>
          ))}
        </SelectField>
      </div>
      {visible.length === 0 ? (
        <EmptyState icon="search" title={items.length === 0 ? "ยังไม่มีข้อสอบในระบบ" : "ไม่พบข้อสอบที่ตรงกับเงื่อนไข"} description={items.length === 0 ? undefined : "ลองเปลี่ยนคำค้นหาหรือสถานะ"} />
      ) : (
        <div className={tableWrap}>
          <table className={tableCls}>
            <caption className="sr-only">ข้อสอบทั้งหมด</caption>
            <thead className={theadCls}>
              <tr>
                <th scope="col" className={thCls}>ข้อสอบ</th>
                <th scope="col" className={thCls}>สถานะ</th>
                <th scope="col" className={thCls}>ครู</th>
                <th scope="col" className={thCls}>รายวิชา</th>
                <th scope="col" className={thCls}>กำหนดสอบ</th>
                <th scope="col" className={thCls}>จำนวนข้อ</th>
                <th scope="col" className={thCls}><span className="sr-only">การดำเนินการ</span></th>
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {visible.map((e) => (
                <tr key={e.id}>
                  <td data-label="ข้อสอบ" className={`${tdCls} break-words font-medium`}>{e.title}</td>
                  <td data-label="สถานะ" className={tdCls}><Badge tone={badgeTone(EXAM_STATUS[e.status].tone)}>{EXAM_STATUS[e.status].label}</Badge></td>
                  <td data-label="ครู" className={`${tdCls} break-words`}>{e.created_by_name ?? "—"}</td>
                  <td data-label="รายวิชา" className={`${tdCls} break-words`}>{e.subject ? `${e.subject.code} ${e.subject.name}` : "—"}</td>
                  <td data-label="กำหนดสอบ" className={tdCls}>{formatDateTime(e.opens_at)}</td>
                  <td data-label="จำนวนข้อ" className={`${tdCls} tabular-nums`}>{e.item_count}</td>
                  <td data-label="" className={tdCls}>
                    {e.status === "draft" ? null : <ReviewLink id={e.id} label={e.status === "pending_approval" ? "ตรวจและพิจารณา" : "ดูรายละเอียด"} variant={e.status === "pending_approval" ? "primary" : "secondary"} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
