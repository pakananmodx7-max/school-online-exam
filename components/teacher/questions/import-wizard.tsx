"use client";

import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import type { ImportCommitResult, ImportPreview, Lookups, Subject } from "@/lib/exams/types";
import { Alert, ErrorState, LoadingState } from "@/components/ui/states";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/layout";
import { useToast } from "@/components/ui/toast";
import { toInput, type Draft } from "./draft";
import { ImportResultStep } from "./import-result-step";
import { ImportReviewStep } from "./import-review-step";
import { ImportSourceStep } from "./import-source-step";
import { cardFromParsed, type ImportCard } from "./import-types";

const STEPS = ["เลือกวิธีนำเข้า", "ตรวจสอบก่อนบันทึก", "ผลการนำเข้า"];

export function QuestionImportWizard({ examId }: { examId: string | null }) {
  const toast = useToast();
  const [subjects, setSubjects] = useState<Subject[] | null>(null);
  const [lookupError, setLookupError] = useState("");
  const [lookupReload, setLookupReload] = useState(0);
  const [subjectId, setSubjectId] = useState("");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [cards, setCards] = useState<ImportCard[]>([]);
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState("");
  const [result, setResult] = useState<ImportCommitResult | null>(null);
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmBack, setConfirmBack] = useState(false);
  const [sourceKey, setSourceKey] = useState(0);
  const savingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<Lookups>("/api/teacher/lookups");
      if (cancelled) return;
      if (r.ok) {
        setSubjects(r.data.subjects);
        setLookupError("");
      } else setLookupError(errorText(r.error));
    })();
    return () => {
      cancelled = true;
    };
  }, [lookupReload]);

  const dirty = step === 2 && cards.some((c) => c.edited || c.removed);
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  function onParsed(p: ImportPreview) {
    setPreview(p);
    setCards(p.questions.map((q, i) => cardFromParsed(q, i + 1)));
    setCommitError("");
    setStep(2);
  }

  const update = (uid: number, patch: (c: ImportCard) => ImportCard) =>
    setCards((list) => list.map((c) => (c.uid === uid ? patch(c) : c)));

  function goBack() {
    if (dirty) setConfirmBack(true);
    else setStep(1);
  }

  async function save() {
    if (savingRef.current) return;
    savingRef.current = true;
    setConfirmSave(false);
    setCommitting(true);
    setCommitError("");
    const questions = cards.filter((c) => !c.removed).map((c) => toInput(c.draft));
    const r = await api<ImportCommitResult>("/api/teacher/questions/import/commit", {
      body: { subject_id: subjectId, ...(examId ? { exam_id: examId } : {}), questions },
    });
    savingRef.current = false;
    setCommitting(false);
    if (!r.ok) {
      setCommitError(errorText(r.error));
      return;
    }
    setResult(r.data);
    setStep(3);
    toast.success(`บันทึกข้อสอบ ${r.data.created} ข้อเข้าคลังแล้ว`);
  }

  function again() {
    setPreview(null);
    setCards([]);
    setResult(null);
    setCommitError("");
    setSourceKey((k) => k + 1);
    setStep(1);
  }

  const activeCount = cards.filter((c) => !c.removed).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="นำเข้าข้อสอบ"
        description="วางข้อความหรืออัปโหลดไฟล์ Word ระบบจะแยกข้อและตัวเลือกให้ตรวจสอบก่อนบันทึก"
        actions={
          <LinkButton href="/teacher/questions" variant="secondary">
            กลับไปคลังข้อสอบ
          </LinkButton>
        }
      />

      {examId ? (
        <Alert tone="info">
          <p>
            ข้อสอบที่นำเข้าจะถูกบันทึกในคลัง และเพิ่มต่อท้ายในข้อสอบที่คุณกำลังจัดทำด้วย{" "}
            <a className="font-medium underline" href={`/teacher/exams/${examId}`}>
              กลับไปที่ข้อสอบ
            </a>
          </p>
        </Alert>
      ) : null}

      <ol aria-label="ขั้นตอน" className="flex flex-wrap gap-2 text-sm">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const current = n === step;
          const done = n < step;
          return (
            <li
              key={label}
              aria-current={current ? "step" : undefined}
              className={`flex items-center gap-2 rounded-full border px-3 py-1.5 ${
                current
                  ? "border-brand-700 bg-brand-50 font-semibold text-brand-800"
                  : done
                    ? "border-success-200 bg-success-50 text-success-800"
                    : "border-line bg-surface text-ink-muted"
              }`}
            >
              <span className="tabular-nums">{done ? "✓" : n}</span>
              <span>{label}</span>
            </li>
          );
        })}
      </ol>

      {subjects === null && !lookupError ? <LoadingState /> : null}
      {lookupError ? <ErrorState message={lookupError} onRetry={() => setLookupReload((n) => n + 1)} /> : null}
      {subjects && subjects.length === 0 ? <Alert tone="pending">ยังไม่มีรายวิชาให้เลือก กรุณาติดต่อฝ่ายวิชาการ</Alert> : null}

      {subjects ? (
        <div hidden={step !== 1}>
          <ImportSourceStep
            key={sourceKey}
            subjects={subjects}
            subjectId={subjectId}
            onSubjectChange={setSubjectId}
            onParsed={onParsed}
          />
        </div>
      ) : null}

      {step === 2 && preview ? (
        <ImportReviewStep
          preview={preview}
          cards={cards}
          examId={examId}
          commitError={commitError}
          committing={committing}
          onChange={(uid: number, draft: Draft) => update(uid, (c) => ({ ...c, draft, edited: true }))}
          onRemove={(uid) => update(uid, (c) => ({ ...c, removed: true }))}
          onRestore={(uid) => update(uid, (c) => ({ ...c, removed: false }))}
          onBack={goBack}
          onSave={() => setConfirmSave(true)}
        />
      ) : null}

      {step === 3 && result ? <ImportResultStep result={result} examId={examId} onAgain={again} /> : null}

      <ConfirmDialog
        open={confirmSave}
        tone="primary"
        title="บันทึกข้อสอบเข้าคลัง"
        message={`ต้องการบันทึก ${activeCount} ข้อเข้าคลังข้อสอบหรือไม่ ระบบจะบันทึกทั้งหมดหรือไม่บันทึกเลย${examId ? " และเพิ่มต่อท้ายในข้อสอบที่กำลังจัดทำ" : ""}`}
        confirmLabel="บันทึก"
        busy={committing}
        onConfirm={save}
        onCancel={() => setConfirmSave(false)}
      />
      <ConfirmDialog
        open={confirmBack}
        tone="danger"
        title="กลับไปขั้นตอนแรก"
        message="การแก้ไขข้อสอบที่ทำไว้ในหน้าตรวจสอบจะหายไป และต้องตรวจสอบข้อความใหม่อีกครั้ง"
        confirmLabel="กลับและทิ้งการแก้ไข"
        onConfirm={() => {
          setConfirmBack(false);
          setStep(1);
        }}
        onCancel={() => setConfirmBack(false)}
      />
    </div>
  );
}
