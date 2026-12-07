"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { formatDateTime } from "@/lib/exams/labels";
import type { ExamDetail } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Icon } from "@/components/ui/icons";
import { Card } from "@/components/ui/layout";
import { Alert } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { checklist } from "./readiness";

export function StepSubmit({
  exam,
  keyConfirmed,
  now,
  anyDirty,
  onSubmitted,
}: {
  exam: ExamDetail;
  keyConfirmed: boolean;
  now: number;
  anyDirty: boolean;
  onSubmitted: () => Promise<void>;
}) {
  const toast = useToast();
  const checks = checklist(exam, keyConfirmed, now);
  const ready = checks.every((c) => c.ok) && !anyDirty;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    const r = await api(`/api/teacher/exams/${exam.id}/submit`, { method: "POST", body: {} });
    setBusy(false);
    setConfirm(false);
    if (!r.ok) {
      setError(errorText(r.error));
      return;
    }
    toast.success("ส่งขออนุมัติแล้ว รอฝ่ายวิชาการพิจารณา");
    await onSubmitted();
  }

  return (
    <Card title="ตรวจทานและส่งขออนุมัติ" description="ตรวจรายการด้านล่างให้ครบ แล้วส่งให้ฝ่ายวิชาการพิจารณา">
      <ul className="space-y-2" aria-label="รายการที่ต้องครบ">
        {checks.map((c) => (
          <li key={c.key} className="flex items-start gap-2">
            {c.ok ? (
              <Icon name="check" className="mt-0.5 size-5 text-success-700" />
            ) : (
              <Icon name="close" className="mt-0.5 size-5 text-danger-700" />
            )}
            <span className="min-w-0">
              <span className={c.ok ? "" : "text-danger-800"}>{c.label}</span>
              <span className="sr-only">{c.ok ? " ครบแล้ว" : " ยังไม่ครบ"}</span>
              {!c.ok && c.hint ? <span className="block text-sm text-danger-700">{c.hint}</span> : null}
            </span>
          </li>
        ))}
      </ul>

      <dl className="mt-5 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
        <Row k="ชื่อข้อสอบ" v={exam.title} />
        <Row k="รายวิชา" v={exam.subject ? `${exam.subject.code} ${exam.subject.name}` : "—"} />
        <Row k="จำนวนข้อ / คะแนนรวม" v={`${exam.items.length} ข้อ / ${exam.total_points} คะแนน`} />
        <Row k="ห้องเรียน" v={exam.classrooms.length ? exam.classrooms.map((c) => c.name).join(", ") : "—"} />
        <Row k="เปิดสอบ" v={formatDateTime(exam.opens_at)} />
        <Row k="ปิดสอบ" v={formatDateTime(exam.closes_at)} />
        <Row k="เวลาทำข้อสอบ" v={exam.duration_minutes ? `${exam.duration_minutes} นาที` : "—"} />
        <Row k="ประกาศผล" v={exam.results_release_at ? formatDateTime(exam.results_release_at) : "เมื่อครู/ฝ่ายวิชาการประกาศ"} />
      </dl>

      {anyDirty ? (
        <div className="mt-4">
          <Alert tone="pending">มีการเปลี่ยนแปลงในบางขั้นตอนที่ยังไม่ได้บันทึก กรุณากด “บันทึกและไปต่อ” ในขั้นตอนนั้นก่อนส่ง</Alert>
        </div>
      ) : null}
      {error ? (
        <div className="mt-4">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}

      <div className="mt-5">
        <Button disabled={!ready} onClick={() => setConfirm(true)}>
          ส่งขออนุมัติ
        </Button>
      </div>

      <ConfirmDialog
        open={confirm}
        tone="primary"
        title="ส่งข้อสอบขออนุมัติ?"
        message="เมื่อส่งแล้วจะแก้ไขไม่ได้จนกว่าฝ่ายวิชาการจะพิจารณา หรือจนกว่าคุณจะถอนกลับมาแก้ไข"
        confirmLabel="ยืนยันการส่ง"
        busy={busy}
        onConfirm={submit}
        onCancel={() => setConfirm(false)}
      />
    </Card>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-ink-muted">{k}</dt>
      <dd className="break-words font-medium">{v}</dd>
    </div>
  );
}
