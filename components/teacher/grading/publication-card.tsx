"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { formatDateTime, fromLocalInput, toLocalInput } from "@/lib/exams/labels";
import type { GradingOverview, ResultPublication } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TextField } from "@/components/ui/field";
import { Card } from "@/components/ui/layout";
import { Alert } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";

type Visibility = ResultPublication["result_visibility"];

export function PublicationCard({ overview, onDone }: { overview: GradingOverview; onDone: () => void }) {
  const { exam, students } = overview;
  const toast = useToast();
  const [visibility, setVisibility] = useState<Visibility>(exam.result_visibility);
  const [scheduling, setScheduling] = useState(false);
  const [releaseAt, setReleaseAt] = useState(toLocalInput(exam.results_release_at));
  const [confirm, setConfirm] = useState<"release" | "hide" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const withEssay = students.filter((s) => s.grading === "pending" || s.grading === "partial" || s.grading === "done");
  const doneCount = withEssay.filter((s) => s.grading === "done").length;
  const notFinal = withEssay.length - doneCount;

  async function post(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setError("");
    const r = await api(`/api/teacher/exams/${exam.id}/results`, { method: "POST", body });
    setBusy(false);
    setConfirm(null);
    if (!r.ok) {
      setError(errorText(r.error));
      return;
    }
    setScheduling(false);
    toast.success(done);
    onDone();
  }

  function schedule() {
    const iso = fromLocalInput(releaseAt);
    if (!iso) {
      setError("กรุณาเลือกเวลาประกาศผล");
      return;
    }
    void post({ action: "schedule", release_at: iso, visibility }, "บันทึกเวลาประกาศผลแล้ว");
  }

  return (
    <Card title="การประกาศผลสอบ">
      <div className="space-y-4">
        <div>
          {exam.results_visible ? (
            <Badge tone="success">ประกาศผลแล้ว นักเรียนเห็นคะแนนได้</Badge>
          ) : exam.results_release_at ? (
            <Badge tone="pending">ตั้งเวลาประกาศผลไว้ {formatDateTime(exam.results_release_at)}</Badge>
          ) : (
            <Badge tone="neutral">ยังไม่ประกาศผล</Badge>
          )}
        </div>
        <p className="tabular-nums">
          ตรวจอัตนัยครบแล้ว {doneCount} จาก {withEssay.length} คน
        </p>
        {notFinal > 0 ? (
          <Alert tone="pending">นักเรียนที่ยังตรวจไม่ครบจะเห็นคะแนนชั่วคราว (เฉพาะคะแนนปรนัย) พร้อมข้อความว่ายังไม่ใช่คะแนนสุดท้าย</Alert>
        ) : null}

        {exam.status === "cancelled" ? (
          <Alert tone="error">การสอบนี้ถูกยกเลิก จึงประกาศผลไม่ได้</Alert>
        ) : !exam.can_publish ? (
          <p className="text-ink-muted">เฉพาะเจ้าของข้อสอบหรือฝ่ายวิชาการเป็นผู้ประกาศผล</p>
        ) : (
          <>
            <fieldset className="min-w-0 space-y-2">
              <legend className="text-sm font-medium text-ink">สิ่งที่นักเรียนเห็น</legend>
              {(
                [
                  ["total", "คะแนนรวมอย่างเดียว"],
                  ["per_item", "คะแนนรายข้อและความคิดเห็นของครู"],
                ] as const
              ).map(([v, label]) => (
                <label key={v} className="flex min-h-11 cursor-pointer items-center gap-2">
                  <input type="radio" name="result-visibility" className="size-5" checked={visibility === v} onChange={() => setVisibility(v)} />
                  <span className="min-w-0 break-words">{label}</span>
                </label>
              ))}
              <p className="text-sm text-ink-muted">ระบบไม่แสดงเฉลยให้นักเรียนในทุกกรณี</p>
            </fieldset>

            {scheduling ? (
              <div className="space-y-2">
                <TextField id="release-at" label="เวลาประกาศผล" type="datetime-local" value={releaseAt} onChange={(e) => setReleaseAt(e.target.value)} className="max-w-xs" />
                <div className="flex flex-wrap gap-2">
                  <Button onClick={schedule} busy={busy} busyLabel="กำลังบันทึก…">
                    บันทึกเวลาประกาศผล
                  </Button>
                  <Button variant="secondary" onClick={() => setScheduling(false)} disabled={busy}>
                    ยกเลิก
                  </Button>
                </div>
              </div>
            ) : null}

            {error ? <Alert tone="error">{error}</Alert> : null}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              <Button onClick={() => setConfirm("release")}>ประกาศผลตอนนี้</Button>
              {!scheduling ? (
                <Button variant="secondary" onClick={() => setScheduling(true)}>
                  ตั้งเวลาประกาศผล
                </Button>
              ) : null}
              {exam.results_visible || exam.results_release_at ? (
                <Button variant="dangerOutline" onClick={() => setConfirm("hide")}>
                  ซ่อนผลสอบ
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirm === "release"}
        tone="primary"
        title="ประกาศผลสอบตอนนี้"
        message={`นักเรียนจะเห็น${visibility === "total" ? "คะแนนรวม" : "คะแนนรายข้อและความคิดเห็นของครู"}ทันที${notFinal > 0 ? " นักเรียนที่ยังตรวจไม่ครบจะเห็นคะแนนชั่วคราว" : ""}`}
        confirmLabel="ยืนยันประกาศผล"
        busy={busy}
        onConfirm={() => void post({ action: "release", visibility }, "ประกาศผลแล้ว")}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "hide"}
        title="ซ่อนผลสอบ"
        message="นักเรียนจะไม่เห็นคะแนนของการสอบนี้อีกจนกว่าจะประกาศผลใหม่ และเวลาที่ตั้งไว้จะถูกยกเลิก"
        confirmLabel="ยืนยันซ่อนผลสอบ"
        busy={busy}
        onConfirm={() => void post({ action: "hide" }, "ซ่อนผลสอบแล้ว")}
        onCancel={() => setConfirm(null)}
      />
    </Card>
  );
}
