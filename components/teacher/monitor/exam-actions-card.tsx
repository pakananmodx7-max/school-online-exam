"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/client/api";
import type { ExamMonitor } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Card } from "@/components/ui/layout";
import { Alert } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { ReasonDialog } from "./reason-dialog";

export function ExamActionsCard({ exam, onDone }: { exam: ExamMonitor["exam"]; onDone: () => void }) {
  const toast = useToast();
  const [dialog, setDialog] = useState<"close" | "cancel" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const canClose = exam.can_close && exam.status === "approved";
  const canCancel = exam.is_admin && (exam.status === "approved" || exam.status === "closed");
  if (!canClose && !canCancel) return null;

  async function run(path: string, body: unknown, done: string) {
    setBusy(true);
    setError("");
    const r = await api(path, { method: "POST", body });
    setBusy(false);
    if (!r.ok) {
      setError(errorText(r.error));
      return;
    }
    setDialog(null);
    toast.success(done);
    onDone();
  }

  return (
    <Card title="การดำเนินการกับการสอบ">
      <div className="flex flex-wrap gap-3">
        {canClose ? (
          <Button variant="secondary" onClick={() => { setError(""); setDialog("close"); }}>
            ปิดการสอบตอนนี้
          </Button>
        ) : null}
        {canCancel ? (
          <Button variant="dangerOutline" onClick={() => { setError(""); setDialog("cancel"); }}>
            ยกเลิกการสอบฉุกเฉิน
          </Button>
        ) : null}
      </div>
      {error && dialog === null ? <div className="mt-3"><Alert tone="error">{error}</Alert></div> : null}
      <ConfirmDialog
        open={dialog === "close"}
        title="ปิดการสอบตอนนี้?"
        message={
          <>
            <p>นักเรียนที่กำลังสอบหรือถูกล็อกจะถูกส่งข้อสอบด้วยคำตอบที่บันทึกไว้ และจะไม่มีใครเข้าสอบได้อีก</p>
            {error ? <p role="alert" className="mt-2 text-danger-700">{error}</p> : null}
          </>
        }
        confirmLabel="ยืนยันปิดการสอบ"
        busy={busy}
        onConfirm={() => run(`/api/teacher/exams/${exam.id}/close`, {}, "ปิดการสอบแล้ว")}
        onCancel={() => setDialog(null)}
      />
      {dialog === "cancel" ? (
        <ReasonDialog
          title="ยกเลิกการสอบฉุกเฉิน"
          tone="danger"
          message="การสอบของนักเรียนทุกคนที่ยังไม่ส่งจะถูกยกเลิก คำตอบที่บันทึกไว้จะยังถูกเก็บไว้ ไม่มีการลบข้อมูล และมีการบันทึกผู้ดำเนินการ"
          confirmLabel="ยืนยันยกเลิกการสอบ"
          busy={busy}
          error={error}
          onConfirm={({ reason }) => run(`/api/admin/exams/${exam.id}/cancel`, { reason }, "ยกเลิกการสอบแล้ว")}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </Card>
  );
}
