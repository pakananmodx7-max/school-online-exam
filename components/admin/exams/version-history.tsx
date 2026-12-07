import { badgeTone } from "./exam-time";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/layout";
import { VERSION_STATUS, formatDateTime } from "@/lib/exams/labels";
import type { ExamVersionSummary } from "@/lib/exams/types";

export function VersionHistory({ versions }: { versions: ExamVersionSummary[] }) {
  return (
    <Card title="ประวัติการส่ง">
      {versions.length === 0 ? (
        <p className="text-ink-muted">ยังไม่เคยส่งขออนุมัติ</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {versions.map((v) => (
            <li key={v.id} className="py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">เวอร์ชัน {v.version_no}</span>
                <Badge tone={badgeTone(VERSION_STATUS[v.status].tone)}>{VERSION_STATUS[v.status].label}</Badge>
                <span className="text-sm text-ink-muted">{v.item_count} ข้อ · {v.total_points} คะแนน</span>
              </div>
              <p className="mt-1 text-sm text-ink-muted">
                ส่งเมื่อ {formatDateTime(v.submitted_at)}
                {v.reviewed_at ? ` · พิจารณาเมื่อ ${formatDateTime(v.reviewed_at)}` : ""}
              </p>
              {v.review_note ? <p className="mt-1 whitespace-pre-wrap break-words text-sm">หมายเหตุ: {v.review_note}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
