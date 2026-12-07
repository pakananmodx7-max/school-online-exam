"use client";

import { useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import type { ExamDetail, Subject } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { Card } from "@/components/ui/layout";
import { inputCls, labelCls } from "@/components/ui/styles";
import { Alert } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { examInput } from "./exam-input";

export function StepDetails({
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
  const [title, setTitle] = useState(exam.title);
  const [subjectId, setSubjectId] = useState(exam.subject_id);
  const [instructions, setInstructions] = useState(exam.instructions ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const track = (t: string, s: string, i: string) =>
    onDirty(t !== exam.title || s !== exam.subject_id || i !== (exam.instructions ?? ""));

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const r = await api(`/api/teacher/exams/${exam.id}`, {
      method: "PATCH",
      body: examInput(exam, { title: title.trim(), subject_id: subjectId, instructions: instructions.trim() || null }),
    });
    if (!r.ok) {
      setBusy(false);
      setError(errorText(r.error));
      return;
    }
    toast.success("บันทึกข้อมูลข้อสอบแล้ว");
    onDirty(false);
    await onSaved();
    setBusy(false);
  }

  return (
    <Card title="ข้อมูลข้อสอบ">
      <form onSubmit={save} className="max-w-2xl space-y-4" aria-label="ข้อมูลข้อสอบ">
        <TextField
          id="exam-title"
          label="ชื่อข้อสอบ"
          required
          maxLength={200}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            track(e.target.value, subjectId, instructions);
          }}
        />
        <SelectField
          id="exam-subject"
          label="รายวิชา"
          required
          value={subjectId}
          onChange={(e) => {
            setSubjectId(e.target.value);
            track(title, e.target.value, instructions);
          }}
        >
          {subjects.some((s) => s.id === subjectId) ? null : (
            <option value={subjectId}>{exam.subject ? `${exam.subject.code} ${exam.subject.name}` : "รายวิชาเดิม"}</option>
          )}
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} {s.name}
            </option>
          ))}
        </SelectField>
        <div>
          <label htmlFor="exam-instructions" className={labelCls}>
            คำชี้แจง (ไม่บังคับ)
          </label>
          <textarea
            id="exam-instructions"
            rows={5}
            maxLength={5000}
            value={instructions}
            onChange={(e) => {
              setInstructions(e.target.value);
              track(title, subjectId, e.target.value);
            }}
            className={`${inputCls} py-2`}
          />
          <p className="mt-1 text-sm text-ink-muted">นักเรียนจะเห็นข้อความนี้ก่อนเริ่มทำข้อสอบ</p>
        </div>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Button type="submit" busy={busy} disabled={!title.trim() || !subjectId} busyLabel="กำลังบันทึก…">
          บันทึกและไปต่อ
        </Button>
      </form>
    </Card>
  );
}
