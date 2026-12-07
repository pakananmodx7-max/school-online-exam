import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { formatDateTime } from "@/lib/exams/labels";
import type { ExamListItem } from "@/lib/exams/types";
import { dayKey, formatDay, timeState } from "./exam-time";
import { ReviewLink } from "./review-link";

export function SchedulePanel({ items, now }: { items: ExamListItem[]; now: number }) {
  if (items.length === 0) {
    return <EmptyState icon="calendar" title="ยังไม่มีข้อสอบที่อนุมัติแล้ว" description="ข้อสอบที่อนุมัติแล้วจะแสดงในตารางสอบตามวันเวลาเปิดสอบ" />;
  }
  const groups = new Map<string, ExamListItem[]>();
  for (const e of items) {
    const key = dayKey(e.opens_at);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  return (
    <div className="space-y-5">
      {[...groups.entries()].map(([key, list]) => (
        <section key={key} aria-label={formatDay(list[0].opens_at)}>
          <h2 className="mb-2 text-base font-semibold text-ink">{formatDay(list[0].opens_at)}</h2>
          <div className={tableWrap}>
            <table className={tableCls}>
              <caption className="sr-only">ตารางสอบ {formatDay(list[0].opens_at)}</caption>
              <thead className={theadCls}>
                <tr>
                  <th scope="col" className={thCls}>เวลา</th>
                  <th scope="col" className={thCls}>ข้อสอบ</th>
                  <th scope="col" className={thCls}>รายวิชา</th>
                  <th scope="col" className={thCls}>ห้องเรียน</th>
                  <th scope="col" className={thCls}>ครู</th>
                  <th scope="col" className={thCls}>สถานะ</th>
                  <th scope="col" className={thCls}><span className="sr-only">การดำเนินการ</span></th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {list.map((e) => {
                  const state = timeState(e, now);
                  return (
                    <tr key={e.id}>
                      <td data-label="เวลา" className={tdCls}>{formatDateTime(e.opens_at)} – {formatDateTime(e.closes_at)}</td>
                      <td data-label="ข้อสอบ" className={`${tdCls} break-words font-medium`}>{e.title}</td>
                      <td data-label="รายวิชา" className={`${tdCls} break-words`}>{e.subject ? `${e.subject.code} ${e.subject.name}` : "—"}</td>
                      <td data-label="ห้องเรียน" className={`${tdCls} break-words`}>{e.classrooms.join(", ") || "—"}</td>
                      <td data-label="ครู" className={`${tdCls} break-words`}>{e.created_by_name ?? "—"}</td>
                      <td data-label="สถานะ" className={tdCls}><Badge tone={state.tone}>{state.label}</Badge></td>
                      <td data-label="" className={`${tdCls} space-x-2 space-y-2`}>
                        <ReviewLink id={e.id} label="ดูรายละเอียด" variant="secondary" />
                        <LinkButton href={`/teacher/exams/${e.id}/monitor`} variant="secondary" size="sm">ควบคุมการสอบ</LinkButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
