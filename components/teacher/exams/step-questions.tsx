"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { QUESTION_TYPE } from "@/lib/exams/labels";
import type { ExamDetail, Question, Subject } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { Card } from "@/components/ui/layout";
import { Alert, EmptyState } from "@/components/ui/states";
import { inputCls } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { NewQuestionDialog } from "./new-question-dialog";
import { QuestionPickerDialog } from "./question-picker-dialog";

type Row = { question: Question; points: string };
const MAX_ITEMS = 300;

const sig = (rows: { id: string; points: string }[]) => rows.map((r) => `${r.id}:${Number(r.points)}`).join("|");

export function StepQuestions({
  exam,
  subjects,
  onSaved,
  onDirty,
}: {
  exam: ExamDetail;
  subjects: Subject[];
  onSaved: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
}) {
  const toast = useToast();
  const serverSig = sig(exam.items.map((i) => ({ id: i.question.id, points: String(i.points) })));
  const [rows, setRows] = useState<Row[]>(() => exam.items.map((i) => ({ question: i.question, points: String(i.points) })));
  const [picker, setPicker] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const dirty = sig(rows.map((r) => ({ id: r.question.id, points: r.points }))) !== serverSig;
  const update = (next: Row[]) => {
    setRows(next);
    onDirty(sig(next.map((r) => ({ id: r.question.id, points: r.points }))) !== serverSig);
  };
  const move = (i: number, d: number) => {
    const next = [...rows];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    update(next);
  };
  const append = (qs: Question[]) => {
    const have = new Set(rows.map((r) => r.question.id));
    update([...rows, ...qs.filter((q) => !have.has(q.id)).map((q) => ({ question: q, points: String(q.points) }))]);
  };

  const badPoints = rows.some((r) => !(Number(r.points) > 0 && Number(r.points) <= 100));
  const total = rows.reduce((s, r) => s + (Number(r.points) || 0), 0);

  async function save() {
    if (busy) return;
    if (badPoints) {
      setError("คะแนนของแต่ละข้อต้องมากกว่า 0 และไม่เกิน 100");
      return;
    }
    setBusy(true);
    setError("");
    const r = await api(`/api/teacher/exams/${exam.id}/questions`, {
      method: "PUT",
      body: { items: rows.map((x) => ({ question_id: x.question.id, points: Number(x.points) })) },
    });
    if (!r.ok) {
      setBusy(false);
      setError(errorText(r.error));
      return;
    }
    toast.success("บันทึกชุดข้อสอบแล้ว");
    onDirty(false);
    await onSaved();
    setBusy(false);
  }

  return (
    <Card
      title="เลือกข้อสอบ"
      description="จัดลำดับข้อและกำหนดคะแนนของแต่ละข้อในข้อสอบชุดนี้"
      actions={
        dirty ? (
          <span role="status" className="rounded-full bg-pending-50 px-3 py-1 text-sm font-medium text-pending-800 ring-1 ring-inset ring-pending-200">
            ยังไม่ได้บันทึก
          </span>
        ) : null
      }
    >
      <div className="flex flex-wrap gap-2">
        <Button icon="plus" onClick={() => setPicker(true)} disabled={rows.length >= MAX_ITEMS}>
          เพิ่มจากคลังข้อสอบ
        </Button>
        <Button variant="secondary" icon="plus" onClick={() => setCreating(true)} disabled={rows.length >= MAX_ITEMS}>
          เขียนข้อสอบใหม่
        </Button>
        <LinkButton href={`/teacher/questions/import?exam_id=${exam.id}`} variant="secondary" icon="upload">
          นำเข้าจากข้อความ / Word
        </LinkButton>
      </div>
      {dirty ? (
        <p className="mt-2 text-sm text-pending-800">
          ถ้าจะนำเข้าจากข้อความ / Word ให้กด “บันทึกและไปต่อ” ก่อน มิฉะนั้นการเปลี่ยนแปลงในหน้านี้จะหาย
        </p>
      ) : null}

      <div className="mt-4">
        {rows.length === 0 ? (
          <EmptyState icon="clipboard" title="ยังไม่มีข้อสอบในชุดนี้" description="เพิ่มจากคลังข้อสอบ เขียนข้อใหม่ หรือนำเข้าจากไฟล์ Word" />
        ) : (
          <ol className="space-y-2">
            {rows.map((r, i) => (
              <li key={r.question.id} className="flex min-w-0 flex-wrap items-start gap-3 rounded-xl border border-line p-3 sm:flex-nowrap">
                <span className="w-8 shrink-0 pt-1 text-right font-semibold tabular-nums">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={r.question.type === "mcq" ? "info" : "neutral"}>{QUESTION_TYPE[r.question.type]}</Badge>
                    {r.question.is_archived ? <Badge tone="danger">เก็บเข้าคลังแล้ว — ต้องนำออก</Badge> : null}
                  </div>
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap break-words">{r.question.stem}</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-end gap-2">
                  <div>
                    <label htmlFor={`pts-${r.question.id}`} className="block text-xs text-ink-muted">
                      คะแนน (ข้อ {i + 1})
                    </label>
                    <input
                      id={`pts-${r.question.id}`}
                      type="number"
                      inputMode="decimal"
                      min={0.01}
                      max={100}
                      step="any"
                      value={r.points}
                      onChange={(e) => update(rows.map((x, k) => (k === i ? { ...x, points: e.target.value } : x)))}
                      className={`${inputCls} !mt-0 w-24`}
                    />
                  </div>
                  <Button variant="secondary" size="sm" aria-label={`เลื่อนข้อ ${i + 1} ขึ้น`} disabled={i === 0} onClick={() => move(i, -1)}>
                    ↑
                  </Button>
                  <Button variant="secondary" size="sm" aria-label={`เลื่อนข้อ ${i + 1} ลง`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}>
                    ↓
                  </Button>
                  <Button variant="dangerOutline" size="sm" aria-label={`นำข้อ ${i + 1} ออกจากชุด`} onClick={() => update(rows.filter((_, k) => k !== i))}>
                    นำออก
                  </Button>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
        <span>
          จำนวนข้อ: <strong className="tabular-nums">{rows.length}</strong>
        </span>
        <span>
          คะแนนรวม: <strong className="tabular-nums">{Math.round(total * 100) / 100}</strong>
        </span>
      </div>

      {error ? (
        <div className="mt-3">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}
      <div className="mt-4">
        <Button onClick={save} busy={busy} busyLabel="กำลังบันทึก…">
          บันทึกและไปต่อ
        </Button>
      </div>

      {picker ? (
        <QuestionPickerDialog
          subjects={subjects}
          defaultSubjectId={exam.subject_id}
          addedIds={new Set(rows.map((r) => r.question.id))}
          remaining={MAX_ITEMS - rows.length}
          onClose={() => setPicker(false)}
          onAdd={(qs) => {
            append(qs);
            setPicker(false);
          }}
        />
      ) : null}
      {creating ? (
        <NewQuestionDialog
          subjects={subjects}
          defaultSubjectId={exam.subject_id}
          onClose={() => setCreating(false)}
          onSaved={(q) => {
            append([q]);
            setCreating(false);
            toast.success("เพิ่มข้อสอบใหม่เข้าชุดแล้ว (อย่าลืมกดบันทึก)");
          }}
        />
      ) : null}
    </Card>
  );
}
