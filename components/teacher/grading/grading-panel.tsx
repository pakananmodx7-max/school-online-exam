"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, errorReason, errorText } from "@/lib/client/api";
import type { GradeSaved, GradingAttempt, GradingOverview, GradingStudent } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Card } from "@/components/ui/layout";
import { Alert, ErrorState, LoadingState } from "@/components/ui/states";
import { hintCls, inputCls, labelCls } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { EssayItemCard, validatePoints, type Draft } from "./essay-item-card";
import { fmt, needsGrading } from "./format";

const toDraft = (points: number | null, feedback: string | null): Draft => ({ points: points === null ? "" : fmt(points), feedback: feedback ?? "" });

export function GradingPanel({
  student,
  queue,
  onClose,
  onSaved,
  onOpenNext,
}: {
  student: GradingStudent;
  /** Students waiting for grading plus this one, in table order. */
  queue: GradingStudent[];
  onClose: () => void;
  /** Refreshes the overview and returns it. */
  onSaved: () => Promise<GradingOverview | null>;
  onOpenNext: (s: GradingStudent) => void;
}) {
  const toast = useToast();
  const attemptId = student.attempt_id;
  const [data, setData] = useState<GradingAttempt | null>(null);
  const [loadError, setLoadError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState<"save" | "next" | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);

  const load = useCallback(async () => {
    const r = await api<GradingAttempt>(`/api/teacher/attempts/${attemptId}/grading`);
    if (!r.ok) {
      setLoadError(errorText(r.error));
      return;
    }
    setLoadError("");
    setData(r.data);
    setDrafts(Object.fromEntries(r.data.items.map((i) => [i.item_id, toDraft(i.points, i.feedback)])));
    setReason("");
    setErrors({});
  }, [attemptId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    void load();
  }, [load]);

  const items = useMemo(() => [...(data?.items ?? [])].sort((a, b) => a.position - b.position), [data]);

  const changed = useMemo(
    () =>
      items.filter((i) => {
        if (!i.answered) return false;
        const d = drafts[i.item_id];
        if (!d) return false;
        const orig = toDraft(i.points, i.feedback);
        return d.points.trim() !== orig.points || d.feedback !== orig.feedback;
      }),
    [items, drafts],
  );
  const dirty = changed.length > 0;
  const needReason =
    !!data?.results_visible &&
    changed.some((i) => {
      const p = drafts[i.item_id].points.trim();
      return i.points !== null && p !== "" && Number(p) !== i.points;
    });
  const reasonOk = reason.trim().length >= 3;

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  /** Returns true when everything that changed was saved. */
  async function save(): Promise<boolean> {
    setSaveError("");
    const errs: Record<string, string> = {};
    for (const i of changed) {
      const p = drafts[i.item_id].points;
      const e = validatePoints(p, i.max_points);
      if (e) errs[i.item_id] = e;
      else if (p.trim() === "" && i.points !== null) errs[i.item_id] = "กรุณากรอกคะแนน (ลบคะแนนที่ตรวจแล้วไม่ได้)";
    }
    setErrors(errs);
    if (Object.keys(errs).length) {
      setSaveError("กรุณาแก้คะแนนที่ไม่ถูกต้องก่อนบันทึก");
      return false;
    }
    if (needReason && !reasonOk) {
      setSaveError("กรุณาระบุเหตุผลที่แก้คะแนน (อย่างน้อย 3 ตัวอักษร)");
      return false;
    }
    let ok = true;
    for (const i of changed) {
      const d = drafts[i.item_id];
      const p = d.points.trim();
      const isChange = i.points !== null && p !== "" && Number(p) !== i.points;
      const body: { points: number | null; feedback: string; reason?: string } = { points: p === "" ? null : Number(p), feedback: d.feedback.trim() };
      if (isChange && data?.results_visible) body.reason = reason.trim();
      const r = await api<GradeSaved>(`/api/teacher/attempts/${attemptId}/grades/${i.item_id}`, { method: "PUT", body });
      if (!r.ok) {
        const msg = errorReason(r.error) === "REASON_REQUIRED" ? "ต้องระบุเหตุผล เพราะประกาศผลแล้ว" : errorText(r.error);
        setErrors((prev) => ({ ...prev, [i.item_id]: msg }));
        setSaveError(`บันทึกข้อ ${i.position} ไม่สำเร็จ: ${msg}`);
        ok = false;
        break;
      }
    }
    return ok;
  }

  async function run(kind: "save" | "next") {
    setBusy(kind);
    const ok = await save();
    if (!ok) {
      // keep what was typed; but refresh baselines of the items that did save
      setBusy(null);
      void onSaved();
      return;
    }
    const fresh = await onSaved();
    if (kind === "save") {
      toast.success("บันทึกคะแนนแล้ว");
      await load();
      setBusy(null);
      return;
    }
    toast.success("บันทึกคะแนนแล้ว");
    const list = fresh?.students ?? queue;
    const idx = list.findIndex((s) => s.student_id === student.student_id);
    const next = list.slice(idx + 1).find((s) => needsGrading(s.grading) && s.attempt_id);
    setBusy(null);
    if (next) onOpenNext(next);
    else {
      toast.success("ตรวจครบทุกคนแล้ว");
      onClose();
    }
  }

  function back() {
    if (dirty) setConfirmLeave(true);
    else onClose();
  }

  const pos = queue.findIndex((s) => s.student_id === student.student_id);
  return (
    <div className="space-y-4">
      <Card>
        <h2 className="break-words text-xl font-semibold text-ink">
          {student.full_name} ({student.student_code})
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          ห้อง {student.classroom} · เลขที่ {student.seat_no ?? "—"}
        </p>
        {pos >= 0 && needsGrading(student.grading) ? (
          <p className="mt-1 text-sm tabular-nums text-ink-muted">
            นักเรียนคนที่ {pos + 1} จาก {queue.length} ที่ต้องตรวจ
          </p>
        ) : null}
      </Card>

      {loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : !data ? (
        <LoadingState />
      ) : (
        <>
          {items.length === 0 ? <Alert tone="info">ข้อสอบนี้ไม่มีข้ออัตนัยที่ต้องตรวจ</Alert> : null}
          {data.results_visible ? <Alert tone="pending">ประกาศผลแล้ว หากแก้คะแนนที่ตรวจไว้ ต้องระบุเหตุผล และนักเรียนจะเห็นคะแนนที่แก้</Alert> : null}
          {items.map((i) => (
            <EssayItemCard
              key={i.item_id}
              item={i}
              draft={drafts[i.item_id] ?? toDraft(i.points, i.feedback)}
              error={errors[i.item_id] ?? ""}
              onChange={(d) => {
                setDrafts((prev) => ({ ...prev, [i.item_id]: d }));
                // A message about the old value is no longer true once the value changes.
                setErrors((prev) => (prev[i.item_id] ? { ...prev, [i.item_id]: "" } : prev));
                setSaveError("");
              }}
            />
          ))}
          {needReason ? (
            <div className="rounded-xl border border-pending-200 bg-pending-50 p-4">
              <label htmlFor="regrade-reason" className={labelCls}>
                เหตุผลที่แก้คะแนน
              </label>
              <textarea
                id="regrade-reason"
                rows={3}
                maxLength={1000}
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={`${inputCls} py-2`}
                aria-describedby="regrade-reason-hint"
              />
              <p id="regrade-reason-hint" className={hintCls}>
                ต้องระบุอย่างน้อย 3 ตัวอักษร เพราะประกาศผลแล้ว เหตุผลจะถูกบันทึกไว้
              </p>
            </div>
          ) : null}
          {saveError ? <Alert tone="error">{saveError}</Alert> : null}
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button onClick={() => void run("save")} busy={busy === "save"} busyLabel="กำลังบันทึก…" disabled={busy !== null || !dirty}>
              บันทึกคะแนน
            </Button>
            <Button onClick={() => void run("next")} busy={busy === "next"} busyLabel="กำลังบันทึก…" disabled={busy !== null}>
              บันทึกและตรวจคนถัดไป
            </Button>
            <Button variant="secondary" onClick={back} disabled={busy !== null}>
              กลับไปรายชื่อ
            </Button>
          </div>
        </>
      )}
      {!data && !loadError ? null : !data ? (
        <Button variant="secondary" onClick={back}>
          กลับไปรายชื่อ
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirmLeave}
        title="ยังมีคะแนนที่ไม่ได้บันทึก"
        message="หากกลับไปรายชื่อตอนนี้ คะแนนและความคิดเห็นที่แก้ไว้จะหายไป"
        confirmLabel="ออกโดยไม่บันทึก"
        onConfirm={() => {
          setConfirmLeave(false);
          onClose();
        }}
        onCancel={() => setConfirmLeave(false)}
      />
    </div>
  );
}
