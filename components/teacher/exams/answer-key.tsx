import { Badge } from "@/components/ui/badge";
import { Icon } from "@/components/ui/icons";
import { QUESTION_TYPE } from "@/lib/exams/labels";
import type { QuestionOption, QuestionType } from "@/lib/exams/types";

export type KeyItem = {
  key: string;
  type: QuestionType;
  points: number;
  stem: string;
  options: QuestionOption[];
  model_answer: string | null;
  rubric: string | null;
  archived?: boolean;
};

/** Every question with its answer key. Question text is plain text. */
export function AnswerKeyList({ items }: { items: KeyItem[] }) {
  return (
    <ol className="space-y-3">
      {items.map((q, i) => (
        <li key={q.key} className="min-w-0 rounded-xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">ข้อ {i + 1}</span>
            <Badge tone={q.type === "mcq" ? "info" : "neutral"}>{QUESTION_TYPE[q.type]}</Badge>
            <span className="text-sm text-ink-muted">{q.points} คะแนน</span>
            {q.archived ? <Badge tone="danger">เก็บเข้าคลังแล้ว</Badge> : null}
          </div>
          <p className="mt-2 whitespace-pre-wrap break-words">{q.stem}</p>
          {q.type === "mcq" ? (
            <ul className="mt-3 space-y-1.5">
              {q.options.map((o, k) => (
                <li
                  key={o.id}
                  className={`flex min-w-0 items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
                    o.is_correct ? "border-success-200 bg-success-50 text-success-800" : "border-line"
                  }`}
                >
                  <span className="shrink-0 font-medium">{String.fromCharCode(0x0e01 + k)}.</span>
                  <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{o.body}</span>
                  {o.is_correct ? (
                    <span className="inline-flex shrink-0 items-center gap-1 font-semibold">
                      <Icon name="check" className="size-4" />
                      เฉลย
                    </span>
                  ) : null}
                </li>
              ))}
              {!q.options.some((o) => o.is_correct) ? (
                <li className="text-sm text-danger-700">ยังไม่มีเฉลย</li>
              ) : null}
            </ul>
          ) : (
            <div className="mt-3 space-y-2 text-sm">
              {q.model_answer ? (
                <div className="rounded-lg border border-success-200 bg-success-50 px-3 py-2 text-success-800">
                  <p className="font-semibold">แนวคำตอบ</p>
                  <p className="whitespace-pre-wrap break-words">{q.model_answer}</p>
                </div>
              ) : (
                <p className="rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-pending-800">ยังไม่มีแนวคำตอบ</p>
              )}
              {q.rubric ? (
                <div className="rounded-lg border border-line px-3 py-2">
                  <p className="font-semibold">เกณฑ์การให้คะแนน</p>
                  <p className="whitespace-pre-wrap break-words">{q.rubric}</p>
                </div>
              ) : null}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
