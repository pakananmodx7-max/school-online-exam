"use client";

import { useId, useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import type { Question, Subject } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { Alert } from "@/components/ui/states";
import { blankDraft, draftFromQuestion, hasErrors, toInput, validateDraft, type Draft } from "./draft";
import { QuestionFields } from "./question-fields";

function parseTags(text: string): string[] {
  return text
    .split(/[,，]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

function tagError(tags: string[]): string | undefined {
  if (tags.length > 10) return "ใส่แท็กได้ไม่เกิน 10 แท็ก";
  if (tags.some((t) => t.length > 40)) return "แต่ละแท็กยาวได้ไม่เกิน 40 ตัวอักษร";
  return undefined;
}

/**
 * Create or edit one question. Saves through /api/teacher/questions and calls
 * `onSaved` with the stored question. With `readOnly` it only shows the
 * question (including the answer key).
 */
export function QuestionEditor({
  subjects,
  initial,
  defaultSubjectId,
  readOnly,
  onSaved,
  onCancel,
}: {
  subjects: Subject[];
  initial?: Question | null;
  defaultSubjectId?: string;
  readOnly?: boolean;
  onSaved(question: Question): void;
  onCancel(): void;
}) {
  const id = useId();
  const [subjectId, setSubjectId] = useState(initial?.subject_id ?? defaultSubjectId ?? "");
  const [draft, setDraft] = useState<Draft>(() => (initial ? draftFromQuestion(initial) : blankDraft()));
  const [difficulty, setDifficulty] = useState(initial?.difficulty ? String(initial.difficulty) : "");
  const [tagsText, setTagsText] = useState(initial?.tags.join(", ") ?? "");
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState("");

  const errors = validateDraft(draft);
  const tags = parseTags(tagsText);
  const tagsErr = tagError(tags);
  const subjectErr = subjectId ? undefined : "กรุณาเลือกรายวิชา";
  const subjectMissing = initial && !subjects.some((s) => s.id === initial.subject_id);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || readOnly) return;
    setAttempted(true);
    setServerError("");
    if (hasErrors(errors) || tagsErr || subjectErr) return;
    setBusy(true);
    const body = {
      ...toInput(draft),
      difficulty: difficulty ? Number(difficulty) : null,
      tags,
      subject_id: subjectId,
    };
    const r = initial
      ? await api<Question>(`/api/teacher/questions/${initial.id}`, { method: "PATCH", body })
      : await api<Question>("/api/teacher/questions", { method: "POST", body });
    setBusy(false);
    if (!r.ok) {
      setServerError(errorText(r.error));
      return;
    }
    onSaved(r.data);
  }

  return (
    <form onSubmit={submit} noValidate aria-label={readOnly ? "ดูข้อสอบ" : initial ? "แก้ไขข้อสอบ" : "เพิ่มข้อสอบ"} className="space-y-4">
      {readOnly && initial && !initial.can_edit ? (
        <Alert tone="info">ข้อสอบนี้เป็นของครูท่านอื่น ดูได้อย่างเดียว (รวมถึงเฉลย) แก้ไขไม่ได้</Alert>
      ) : null}
      {subjects.length === 0 && !readOnly ? (
        <Alert tone="pending">ยังไม่มีรายวิชาให้เลือก กรุณาติดต่อฝ่ายวิชาการ</Alert>
      ) : null}

      <fieldset disabled={readOnly || busy} className="min-w-0 space-y-4 border-0 p-0">
        <SelectField
          id={`${id}-subject`}
          label="รายวิชา"
          value={subjectId}
          onChange={(e) => setSubjectId(e.target.value)}
          required
        >
          <option value="">เลือกรายวิชา</option>
          {subjectMissing && initial ? (
            <option value={initial.subject_id}>
              {initial.subject ? `${initial.subject.code} ${initial.subject.name}` : "รายวิชาเดิม"}
            </option>
          ) : null}
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} {s.name}
            </option>
          ))}
        </SelectField>
        {attempted && subjectErr ? <p className="-mt-3 text-sm text-danger-700">{subjectErr}</p> : null}

        <QuestionFields
          idPrefix={id}
          draft={draft}
          errors={attempted ? errors : undefined}
          disabled={readOnly || busy}
          onChange={setDraft}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            id={`${id}-tags`}
            label="แท็ก (ไม่บังคับ)"
            hint="คั่นด้วยเครื่องหมายจุลภาค เช่น สมการ, บทที่ 2"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            error={attempted ? tagsErr : undefined}
          />
          <SelectField
            id={`${id}-difficulty`}
            label="ความยาก (ไม่บังคับ)"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
          >
            <option value="">ไม่ระบุ</option>
            <option value="1">1 (ง่ายมาก)</option>
            <option value="2">2 (ง่าย)</option>
            <option value="3">3 (ปานกลาง)</option>
            <option value="4">4 (ยาก)</option>
            <option value="5">5 (ยากมาก)</option>
          </SelectField>
        </div>
      </fieldset>

      {serverError ? <Alert tone="error">{serverError}</Alert> : null}
      {attempted && (hasErrors(errors) || tagsErr || subjectErr) ? (
        <Alert tone="error">ยังบันทึกไม่ได้ กรุณาแก้ไขช่องที่มีข้อความสีแดงก่อน</Alert>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {readOnly ? "ปิด" : "ยกเลิก"}
        </Button>
        {!readOnly ? (
          <Button type="submit" busy={busy} busyLabel="กำลังบันทึก…">
            {initial ? "บันทึกการแก้ไข" : "บันทึกข้อสอบ"}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
