"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorReason, errorText } from "@/lib/client/api";
import { EXAM_STATUS, formatDateTime } from "@/lib/exams/labels";
import type { ExamMonitor, IssuedCode, MonitorStudent } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/layout";
import { Alert, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { CountTiles, type StatusFilter } from "./count-tiles";
import { ExamActionsCard } from "./exam-actions-card";
import { HistoryDialog } from "./history-dialog";
import { ReasonDialog } from "./reason-dialog";
import { StaffCard } from "./staff-card";
import { StudentsTable, type RowAction } from "./students-table";
import { clock, useTick } from "./time";
import { UnlockCodeDialog } from "./unlock-code-dialog";

type Admin = Exclude<RowAction, "issue" | "history">;
type Dialog =
  | { kind: "history"; student: MonitorStudent }
  | { kind: "code"; student: MonitorStudent; issued: IssuedCode }
  | { kind: Admin; student: MonitorStudent };

const ADMIN_TEXT: Record<Admin, { title: string; confirm: string; done: string; message: string; tone?: "danger" }> = {
  reinstate: {
    title: "คืนสถานะการสอบ",
    confirm: "ยืนยันคืนสถานะ",
    done: "คืนสถานะการสอบแล้ว",
    message: "คำตอบที่บันทึกไว้จะยังอยู่ครบ นักเรียนสอบต่อได้ทันที และการออกจากหน้าสอบครั้งถัดไปจะถูกระงับอีก (จำนวนครั้งที่ปลดล็อกไม่ถูกรีเซ็ต) หากหมดเวลาของนักเรียนแล้ว ให้เพิ่มเวลาก่อน",
  },
  finalize: {
    title: "รับคำตอบเป็นการส่ง",
    confirm: "ยืนยันรับคำตอบ",
    done: "รับคำตอบเป็นการส่งแล้ว",
    message: "ระบบจะถือว่านักเรียนส่งข้อสอบด้วยคำตอบที่บันทึกไว้ และนักเรียนจะกลับเข้าสอบไม่ได้อีก",
  },
  extend: {
    title: "เพิ่มเวลาสอบ",
    confirm: "ยืนยันเพิ่มเวลา",
    done: "เพิ่มเวลาสอบแล้ว",
    message: "เวลาสอบของนักเรียนคนนี้จะยาวขึ้นตามจำนวนนาทีที่ระบุ และมีการบันทึกเหตุผลไว้ในประวัติ",
  },
};

export function ExamMonitorScreen({ examId }: { examId: string }) {
  const toast = useToast();
  const now = useTick();
  const [monitor, setMonitor] = useState<ExamMonitor | null>(null);
  const [offset, setOffset] = useState(0);
  const [loadError, setLoadError] = useState<{ text: string; notFound: boolean } | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [issuingId, setIssuingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    const sent = Date.now();
    const r = await api<ExamMonitor>(`/api/teacher/exams/${examId}/monitor`);
    inFlight.current = false;
    setRefreshing(false);
    if (r.ok) {
      const received = Date.now();
      setOffset(new Date(r.data.server_now).getTime() - (sent + received) / 2);
      setMonitor(r.data);
      setUpdatedAt(received);
      setRefreshError(false);
      setLoadError(null);
    } else {
      setRefreshError(true);
      setLoadError({ text: errorText(r.error), notFound: r.error.code === "NOT_FOUND" });
    }
  }, [examId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    void load();
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 5000);
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  async function issue(student: MonitorStudent) {
    if (!student.attempt_id) return;
    setIssuingId(student.attempt_id);
    const r = await api<IssuedCode>(`/api/teacher/attempts/${student.attempt_id}/unlock-code`, { method: "POST", body: {} });
    setIssuingId(null);
    if (!r.ok) {
      toast.error(errorText(r.error));
      void load();
      return;
    }
    setDialog({ kind: "code", student, issued: r.data });
    void load();
  }

  function onAction(a: RowAction, student: MonitorStudent) {
    setDialogError("");
    if (a === "issue") void issue(student);
    else setDialog({ kind: a, student });
  }

  async function adminRun(kind: Admin, student: MonitorStudent, v: { reason: string; minutes: number }) {
    setBusy(true);
    setDialogError("");
    const body = kind === "extend" ? { minutes: v.minutes, reason: v.reason } : { reason: v.reason };
    const r = await api(`/api/admin/attempts/${student.attempt_id}/${kind}`, { method: "POST", body });
    setBusy(false);
    if (!r.ok) {
      setDialogError(errorReason(r.error) === "ATTEMPT_TIME_OVER" ? `${errorText(r.error)} (เพิ่มเวลาให้นักเรียนก่อน แล้วลองใหม่)` : errorText(r.error));
      return;
    }
    setDialog(null);
    toast.success(ADMIN_TEXT[kind].done);
    void load();
  }

  if (!monitor) {
    if (loadError) {
      return (
        <div className="space-y-4">
          <ErrorState message={loadError.notFound ? "ไม่พบข้อสอบนี้ หรือคุณไม่ได้เป็นผู้ดูแลการสอบ" : loadError.text} onRetry={loadError.notFound ? undefined : () => void load()} />
          <p className="text-center">
            <Link href="/teacher/exams" className="inline-flex min-h-11 items-center text-brand-700 hover:underline">← กลับไปรายการข้อสอบ</Link>
          </p>
        </div>
      );
    }
    return <LoadingState />;
  }

  const { exam, students, counts } = monitor;
  const st = EXAM_STATUS[exam.status];
  const dlg = dialog;
  return (
    <div className="space-y-4">
      <p>
        <Link href={exam.is_admin ? `/admin/exams/${exam.id}` : `/teacher/exams/${exam.id}`} className="inline-flex min-h-11 items-center text-brand-700 hover:underline">
          ← กลับไปหน้าข้อสอบ
        </Link>
      </p>
      <nav aria-label="หน้าที่เกี่ยวข้องกับการสอบนี้" className="flex flex-wrap gap-2">
        <LinkButton href={`/teacher/exams/${exam.id}/readiness`} variant="secondary" size="sm">
          ความพร้อมของอุปกรณ์
        </LinkButton>
        <LinkButton href={`/teacher/exams/${exam.id}/grading`} variant="secondary" size="sm">
          ตรวจข้อสอบและประกาศผล
        </LinkButton>
        <LinkButton href={`/teacher/reports/exams/${exam.id}`} variant="secondary" size="sm">
          รายงานคะแนน
        </LinkButton>
      </nav>
      <PageHeader
        title={`ควบคุมการสอบ: ${exam.title}`}
        description={`${formatDateTime(exam.opens_at)} – ${formatDateTime(exam.closes_at)} · ${exam.duration_minutes} นาที · ${exam.item_count} ข้อ`}
        actions={
          <>
            <Badge tone={st.tone}>{st.label}</Badge>
            <span className="self-center text-sm text-ink-muted" aria-live="off">
              อัปเดตล่าสุด {updatedAt ? clock(updatedAt) : "—"}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void load()} busy={refreshing} busyLabel="รีเฟรช">
              รีเฟรช
            </Button>
          </>
        }
      />
      {refreshError ? (
        <div className="rounded-lg border border-pending-200 bg-pending-50 px-4 py-3 text-sm text-pending-800" role="status">
          รีเฟรชข้อมูลไม่สำเร็จ ข้อมูลที่แสดงอาจไม่เป็นปัจจุบัน ระบบจะลองใหม่อัตโนมัติ
        </div>
      ) : null}
      {exam.status === "cancelled" ? <Alert tone="error">การสอบนี้ถูกยกเลิกแล้ว</Alert> : null}
      {exam.status === "closed" ? <Alert tone="info">การสอบนี้ปิดแล้ว</Alert> : null}
      {exam.unlock_issuers === "admin_only" && !exam.can_issue_codes ? (
        <Alert tone="info">ข้อสอบนี้กำหนดให้ฝ่ายวิชาการเป็นผู้ออกรหัส</Alert>
      ) : null}

      {students.length === 0 ? (
        <EmptyState icon="users" title="ยังไม่มีนักเรียนที่มีสิทธิ์สอบ" description="ตรวจสอบว่าได้กำหนดห้องเรียนของข้อสอบนี้แล้ว และห้องมีนักเรียนอยู่" />
      ) : (
        <>
          <CountTiles counts={counts} active={filter} onSelect={setFilter} />
          <StudentsTable monitor={monitor} now={now} offset={offset} filter={filter} issuingId={issuingId} onAction={onAction} />
        </>
      )}

      <ExamActionsCard exam={exam} onDone={() => void load()} />
      <StaffCard examId={exam.id} />
      <p className="text-sm text-ink-muted">เหตุการณ์เป็นบันทึกสิ่งที่ระบบตรวจพบ ไม่ใช่ข้อสรุปว่านักเรียนทำผิด</p>

      {dlg?.kind === "history" ? <HistoryDialog student={dlg.student} onClose={() => setDialog(null)} /> : null}
      {dlg?.kind === "code" ? <UnlockCodeDialog student={dlg.student} issued={dlg.issued} now={now} onClose={() => setDialog(null)} /> : null}
      {dlg && (dlg.kind === "reinstate" || dlg.kind === "finalize" || dlg.kind === "extend") ? (
        <ReasonDialog
          key={`${dlg.kind}-${dlg.student.student_id}`}
          title={`${ADMIN_TEXT[dlg.kind].title}: ${dlg.student.full_name}`}
          message={ADMIN_TEXT[dlg.kind].message}
          confirmLabel={ADMIN_TEXT[dlg.kind].confirm}
          withMinutes={dlg.kind === "extend"}
          busy={busy}
          error={dialogError}
          onConfirm={(v) => void adminRun(dlg.kind as Admin, dlg.student, v)}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
