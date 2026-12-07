import { Badge } from "@/components/ui/badge";
import { tableCls, tableWrap, tbodyCls, tdCls, theadCls, thCls } from "@/components/ui/styles";
import type { MyResultItem } from "@/lib/exams/types";
import { formatScore } from "./format";

export function ItemTable({ items }: { items: MyResultItem[] }) {
  return (
    <div className={tableWrap}>
      <table className={tableCls}>
        <caption className="sr-only">คะแนนรายข้อ</caption>
        <thead className={theadCls}>
          <tr>
            <th scope="col" className={thCls}>ข้อ</th>
            <th scope="col" className={thCls}>ประเภท</th>
            <th scope="col" className={thCls}>คะแนนที่ได้</th>
            <th scope="col" className={thCls}>คะแนนเต็ม</th>
          </tr>
        </thead>
        <tbody className={tbodyCls}>
          {items.map((it) => (
            <tr key={it.number}>
              <td data-label="ข้อ" className={`${tdCls} font-medium`}>{it.number}</td>
              <td data-label="ประเภท" className={tdCls}>
                {it.type === "mcq" ? "ปรนัย" : "อัตนัย"}
                {!it.answered ? <span className="ml-2 text-xs text-ink-muted">ไม่ได้ตอบ</span> : null}
              </td>
              <td data-label="คะแนนที่ได้" className={`${tdCls} tabular-nums`}>
                {it.graded && it.points !== null ? formatScore(it.points) : <Badge tone="pending">รอตรวจ</Badge>}
              </td>
              <td data-label="คะแนนเต็ม" className={`${tdCls} tabular-nums`}>{formatScore(it.max_points)}</td>
              {it.feedback ? (
                <td data-label="ความคิดเห็นของครู" className={`${tdCls} min-w-0`}>
                  <div className="min-w-0">
                    <p className="hidden text-xs font-medium text-ink-muted md:block">ความคิดเห็นของครู</p>
                    <p className="whitespace-pre-wrap break-words">{it.feedback}</p>
                  </div>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
