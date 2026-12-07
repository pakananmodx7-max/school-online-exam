"use client";

import type { ExamDetail } from "@/lib/exams/types";
import { Card } from "@/components/ui/layout";
import { Alert, EmptyState } from "@/components/ui/states";
import { AnswerKeyList } from "./answer-key";
import { examKeyItems } from "./key-items";

export type KeyWarnings = { archived: number; essayNoRubric: number; essayNoModel: number; mcqNoKey: number };

export function keyWarnings(exam: ExamDetail): KeyWarnings {
  const qs = exam.items.map((i) => i.question);
  return {
    archived: qs.filter((q) => q.is_archived).length,
    essayNoRubric: qs.filter((q) => q.type === "essay" && !q.rubric).length,
    essayNoModel: qs.filter((q) => q.type === "essay" && !q.model_answer).length,
    mcqNoKey: qs.filter((q) => q.type === "mcq" && !q.options.some((o) => o.is_correct)).length,
  };
}

export function StepReviewKey({
  exam,
  confirmed,
  onConfirm,
  dirtyPaper,
}: {
  exam: ExamDetail;
  confirmed: boolean;
  onConfirm: (value: boolean) => void;
  dirtyPaper: boolean;
}) {
  const mcq = exam.items.filter((i) => i.question.type === "mcq").length;
  const essay = exam.items.length - mcq;
  const w = keyWarnings(exam);

  return (
    <Card title="ตรวจเฉลย" description="ตรวจเฉลยของทุกข้อให้ถูกต้องก่อนส่งขออนุมัติ">
      {exam.items.length === 0 ? (
        <EmptyState icon="clipboard" title="ยังไม่มีข้อสอบในชุดนี้" description="กลับไปขั้นตอน “เลือกข้อสอบ” เพื่อเพิ่มข้อสอบ" />
      ) : (
        <div className="space-y-4">
          {dirtyPaper ? <Alert tone="pending">ชุดข้อสอบมีการเปลี่ยนแปลงที่ยังไม่ได้บันทึก หน้านี้แสดงเฉพาะส่วนที่บันทึกแล้ว</Alert> : null}
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["ปรนัย", `${mcq} ข้อ`],
              ["อัตนัย", `${essay} ข้อ`],
              ["จำนวนข้อทั้งหมด", `${exam.items.length} ข้อ`],
              ["คะแนนรวม", `${exam.total_points}`],
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-slate-50 px-3 py-2">
                <dt className="text-sm text-ink-muted">{k}</dt>
                <dd className="text-lg font-semibold tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>

          {w.archived || w.essayNoRubric || w.essayNoModel || w.mcqNoKey ? (
            <ul className="space-y-2" aria-label="ข้อควรตรวจสอบ">
              {w.archived ? (
                <li>
                  <Alert tone="error">มี {w.archived} ข้อที่ถูกเก็บเข้าคลังแล้ว ต้องนำออกจากชุดก่อนจึงจะส่งขออนุมัติได้</Alert>
                </li>
              ) : null}
              {w.mcqNoKey ? (
                <li>
                  <Alert tone="error">มีข้อปรนัย {w.mcqNoKey} ข้อที่ยังไม่มีเฉลย</Alert>
                </li>
              ) : null}
              {w.essayNoRubric ? (
                <li>
                  <Alert tone="pending">ข้ออัตนัย {w.essayNoRubric} ข้อยังไม่มีเกณฑ์การให้คะแนน (ส่งขออนุมัติได้ แต่ควรเพิ่มเพื่อให้ตรวจง่ายขึ้น)</Alert>
                </li>
              ) : null}
              {w.essayNoModel ? (
                <li>
                  <Alert tone="pending">ข้ออัตนัย {w.essayNoModel} ข้อยังไม่มีแนวคำตอบ</Alert>
                </li>
              ) : null}
            </ul>
          ) : (
            <Alert tone="success">ไม่พบข้อที่น่าสงสัย</Alert>
          )}

          <AnswerKeyList items={examKeyItems(exam)} />

          <label className="flex min-h-11 items-start gap-3 rounded-xl border border-line bg-slate-50 px-4 py-3">
            <input
              type="checkbox"
              className="mt-1 size-5 shrink-0"
              checked={confirmed}
              disabled={w.archived > 0}
              onChange={(e) => onConfirm(e.target.checked)}
            />
            <span>ฉันตรวจเฉลยครบทุกข้อแล้ว</span>
          </label>
        </div>
      )}
    </Card>
  );
}
