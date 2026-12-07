import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { formatDateTime } from "@/lib/exams/labels";
import type { ExamListItem } from "@/lib/exams/types";
import { ReviewLink } from "./review-link";

export function PendingPanel({ items }: { items: ExamListItem[] }) {
  if (items.length === 0) {
    return <EmptyState icon="check" title="ไม่มีข้อสอบรออนุมัติ" description="เมื่อครูส่งข้อสอบขออนุมัติ รายการจะแสดงที่นี่ เรียงตามที่ส่งมาก่อน" />;
  }
  return (
    <div className={tableWrap}>
      <table className={tableCls}>
        <caption className="sr-only">ข้อสอบที่รออนุมัติ</caption>
        <thead className={theadCls}>
          <tr>
            <th scope="col" className={thCls}>ข้อสอบ</th>
            <th scope="col" className={thCls}>ครูผู้ส่ง</th>
            <th scope="col" className={thCls}>รายวิชา</th>
            <th scope="col" className={thCls}>ห้องเรียน</th>
            <th scope="col" className={thCls}>กำหนดสอบ</th>
            <th scope="col" className={thCls}>จำนวนข้อ</th>
            <th scope="col" className={thCls}>ส่งเมื่อ</th>
            <th scope="col" className={thCls}><span className="sr-only">การดำเนินการ</span></th>
          </tr>
        </thead>
        <tbody className={tbodyCls}>
          {items.map((e) => (
            <tr key={e.id}>
              <td data-label="ข้อสอบ" className={`${tdCls} min-w-0 break-words font-medium`}>
                {e.title}
                {e.version_no ? <span className="ml-2 align-middle"><Badge tone="pending">เวอร์ชัน {e.version_no}</Badge></span> : null}
              </td>
              <td data-label="ครูผู้ส่ง" className={`${tdCls} break-words`}>{e.created_by_name ?? "—"}</td>
              <td data-label="รายวิชา" className={`${tdCls} break-words`}>{e.subject ? `${e.subject.code} ${e.subject.name}` : "—"}</td>
              <td data-label="ห้องเรียน" className={`${tdCls} break-words`}>{e.classrooms.length ? e.classrooms.join(", ") : "—"}</td>
              <td data-label="กำหนดสอบ" className={tdCls}>
                {formatDateTime(e.opens_at)} – {formatDateTime(e.closes_at)}
              </td>
              <td data-label="จำนวนข้อ" className={`${tdCls} tabular-nums`}>{e.item_count} ข้อ</td>
              <td data-label="ส่งเมื่อ" className={tdCls}>{formatDateTime(e.submitted_at)}</td>
              <td data-label="" className={tdCls}><ReviewLink id={e.id} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
