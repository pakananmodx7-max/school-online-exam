import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/layout";
import { Icon } from "@/components/ui/icons";
import { QUESTION_TYPE } from "@/lib/exams/labels";
import type { ExamVersionDetail } from "@/lib/exams/types";

const LABELS = "กขคงจฉ";

export function VersionPaper({ version }: { version: ExamVersionDetail }) {
  const mcq = version.items.filter((i) => i.type === "mcq").length;
  const essay = version.items.length - mcq;
  return (
    <Card
      title={`ข้อสอบฉบับที่ส่งมา (เวอร์ชัน ${version.version_no})`}
      description={`${version.item_count} ข้อ · คะแนนรวม ${version.total_points} · ปรนัย ${mcq} ข้อ · อัตนัย ${essay} ข้อ`}
    >
      {version.items.length === 0 ? (
        <p className="text-ink-muted">เวอร์ชันนี้ไม่มีข้อสอบ</p>
      ) : (
        <ol className="space-y-4">
          {[...version.items].sort((a, b) => a.position - b.position).map((item, index) => (
            <li key={item.id} className="min-w-0 rounded-lg border border-line p-3 sm:p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">ข้อ {index + 1}</span>
                <Badge tone="info">{QUESTION_TYPE[item.type]}</Badge>
                <Badge>{item.points} คะแนน</Badge>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words">{item.stem}</p>
              {item.type === "mcq" ? (
                <ul className="mt-3 space-y-2">
                  {item.options.map((o, oi) => (
                    <li
                      key={o.id}
                      className={`flex min-w-0 items-start gap-2 rounded-lg border px-3 py-2 ${o.is_correct ? "border-success-200 bg-success-50 text-success-800" : "border-line"}`}
                    >
                      <span className="shrink-0 font-medium">{LABELS[oi] ?? oi + 1}.</span>
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{o.body}</span>
                      {o.is_correct ? (
                        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold">
                          <Icon name="check" className="size-4" />
                          เฉลย
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="mt-3 space-y-2 text-sm">
                  {item.model_answer ? (
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <p className="font-medium">แนวคำตอบ</p>
                      <p className="whitespace-pre-wrap break-words">{item.model_answer}</p>
                    </div>
                  ) : null}
                  {item.rubric ? (
                    <div className="rounded-lg bg-slate-50 px-3 py-2">
                      <p className="font-medium">เกณฑ์การให้คะแนน</p>
                      <p className="whitespace-pre-wrap break-words">{item.rubric}</p>
                    </div>
                  ) : (
                    <p className="rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-pending-800">ข้อนี้ยังไม่มีเกณฑ์การให้คะแนน</p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
