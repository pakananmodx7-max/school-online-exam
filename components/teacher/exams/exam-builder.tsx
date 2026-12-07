"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorText } from "@/lib/client/api";
import type { ExamDetail, Lookups } from "@/lib/exams/types";
import { Button, LinkButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PageHeader } from "@/components/ui/layout";
import { Alert, ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { ReadOnlySummary } from "./readonly-summary";
import { stepDone } from "./readiness";
import { StepDetails } from "./step-details";
import { StepNav } from "./step-nav";
import { StepQuestions } from "./step-questions";
import { StepReviewKey } from "./step-review-key";
import { StepSchedule } from "./step-schedule";
import { StepSubmit } from "./step-submit";
import { ExamStatusBadge } from "./status-badge";
import { useNow } from "./use-now";
import { VersionsCard } from "./versions-card";

type Loaded = { key: number; exam?: ExamDetail; lookups?: Lookups; error?: string; notFound?: boolean };

export function ExamBuilder({ examId }: { examId: string }) {
  const router = useRouter();
  const toast = useToast();
  const now = useNow();
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [step, setStep] = useState(0);
  const [confirmedSig, setConfirmedSig] = useState<string | null>(null);
  const [dirty, setDirty] = useState({ details: false, questions: false, schedule: false });
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [e, l] = await Promise.all([
        api<ExamDetail>(`/api/teacher/exams/${examId}`),
        api<Lookups>("/api/teacher/lookups"),
      ]);
      if (cancelled) return;
      if (!e.ok) {
        const notFound = e.error.code === "NOT_FOUND" || e.error.code === "FORBIDDEN";
        setLoaded({ key: reload, error: notFound ? "ไม่พบข้อสอบนี้ หรือข้อสอบนี้ไม่ใช่ของคุณ" : errorText(e.error), notFound });
      } else if (!l.ok) {
        setLoaded({ key: reload, error: errorText(l.error) });
      } else {
        setLoaded({ key: reload, exam: e.data, lookups: l.data });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [examId, reload]);

  const refresh = useCallback(async () => setReload((n) => n + 1), []);
  const exam = loaded?.exam;
  const lookups = loaded?.lookups;
  const loading = loaded?.key !== reload;

  if (!exam || !lookups) {
    return (
      <div className="space-y-4">
        <PageHeader title="สร้างและแก้ไขข้อสอบ" actions={<LinkButton href="/teacher/exams" variant="secondary">กลับไปรายการข้อสอบ</LinkButton>} />
        {loading ? <LoadingState /> : null}
        {!loading && loaded?.error ? (
          <>
            <ErrorState message={loaded.error} onRetry={loaded.notFound ? undefined : () => setReload((n) => n + 1)} />
          </>
        ) : null}
      </div>
    );
  }

  const paperSig = exam.items.map((i) => `${i.question.id}:${i.points}:${i.question.revision}`).join("|");
  const keyConfirmed = confirmedSig === paperSig && exam.items.length > 0;
  const done = stepDone(exam, keyConfirmed, now);
  const anyDirty = dirty.details || dirty.questions || dirty.schedule;
  const setDirtyFor = (k: keyof typeof dirty) => (v: boolean) => setDirty((d) => (d[k] === v ? d : { ...d, [k]: v }));

  async function advance(from: number) {
    await refresh();
    setStep(Math.min(from + 1, 4));
  }

  async function archive() {
    setArchiving(true);
    setArchiveError("");
    const r = await api(`/api/teacher/exams/${examId}`, { method: "DELETE" });
    setArchiving(false);
    setArchiveOpen(false);
    if (!r.ok) {
      setArchiveError(errorText(r.error));
      return;
    }
    toast.success("เก็บข้อสอบเข้าคลังแล้ว");
    router.push("/teacher/exams");
  }

  const returnNote = exam.status === "returned" ? (exam.versions[0]?.review_note ?? null) : null;
  const header = (
    <PageHeader
      title={exam.title}
      description={exam.subject ? `${exam.subject.code} ${exam.subject.name}` : undefined}
      actions={
        <>
          <span className="self-center">
            <ExamStatusBadge status={exam.status} />
          </span>
          <LinkButton href="/teacher/exams" variant="secondary">
            กลับไปรายการข้อสอบ
          </LinkButton>
        </>
      }
    />
  );

  return (
    <div className="space-y-4">
      {header}

      {exam.can_edit ? (
        <>
          {exam.status === "returned" ? (
            <Alert tone="error">
              <strong>ฝ่ายวิชาการส่งกลับให้แก้ไข</strong>
              <p className="whitespace-pre-wrap break-words">{returnNote ?? "ไม่ได้ระบุเหตุผล"}</p>
            </Alert>
          ) : null}

          <StepNav current={step} done={done} onGo={setStep} />

          <div hidden={step !== 0}>
            <StepDetails
              key={`d:${exam.title}|${exam.subject_id}|${exam.instructions ?? ""}`}
              exam={exam}
              subjects={lookups.subjects}
              onSaved={() => advance(0)}
              onDirty={setDirtyFor("details")}
            />
          </div>
          <div hidden={step !== 1}>
            <StepQuestions
              key={`q:${paperSig}`}
              exam={exam}
              subjects={lookups.subjects}
              onSaved={() => advance(1)}
              onDirty={setDirtyFor("questions")}
            />
          </div>
          <div hidden={step !== 2}>
            <StepReviewKey
              exam={exam}
              confirmed={keyConfirmed}
              onConfirm={(v) => setConfirmedSig(v ? paperSig : null)}
              dirtyPaper={dirty.questions}
            />
            <div className="mt-4">
              <Button onClick={() => setStep(3)}>ไปขั้นตอนถัดไป</Button>
            </div>
          </div>
          <div hidden={step !== 3}>
            <StepSchedule
              key={`s:${exam.opens_at}|${exam.closes_at}|${exam.duration_minutes}|${exam.shuffle_questions}|${exam.shuffle_options}|${exam.result_visibility}|${exam.results_release_at}|${exam.classrooms.map((c) => c.id).join(",")}`}
              exam={exam}
              classrooms={lookups.classrooms}
              onSaved={() => advance(3)}
              onDirty={setDirtyFor("schedule")}
            />
          </div>
          <div hidden={step !== 4}>
            <StepSubmit exam={exam} keyConfirmed={keyConfirmed} now={now} anyDirty={anyDirty} onSubmitted={refresh} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant="dangerOutline" onClick={() => setArchiveOpen(true)}>
              เก็บข้อสอบเข้าคลัง
            </Button>
          </div>
          {archiveError ? <Alert tone="error">{archiveError}</Alert> : null}
        </>
      ) : (
        <ReadOnlySummary exam={exam} onReopened={async () => { setStep(0); await refresh(); }} />
      )}

      <VersionsCard examId={exam.id} versions={exam.versions} />

      <ConfirmDialog
        open={archiveOpen}
        title="เก็บข้อสอบเข้าคลัง?"
        message="ข้อสอบชุดนี้จะถูกซ่อนจากรายการข้อสอบของคุณและแก้ไขไม่ได้อีก (ข้อสอบรายข้อในคลังข้อสอบไม่ได้รับผลกระทบ)"
        confirmLabel="เก็บเข้าคลัง"
        busy={archiving}
        onConfirm={archive}
        onCancel={() => setArchiveOpen(false)}
      />
    </div>
  );
}
