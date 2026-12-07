"use client";

import { badgeTone } from "./exam-time";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PageHeader } from "@/components/ui/layout";
import { Alert, ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { api, errorText, type ApiFailure } from "@/lib/client/api";
import { EXAM_STATUS } from "@/lib/exams/labels";
import type { ExamDetail, ExamVersionDetail } from "@/lib/exams/types";
import { ExamInfoCard } from "./exam-info-card";
import { ExamPolicyCard } from "./exam-policy-card";
import { ReturnDialog } from "./return-dialog";
import { VersionHistory } from "./version-history";
import { VersionPaper } from "./version-paper";

type Loaded = { key: number; exam?: ExamDetail; version?: ExamVersionDetail | null; error?: string; versionError?: string };
type Dialog = "approve" | "return" | "reopen" | null;

export function ExamReview({ id }: { id: string }) {
  const toast = useToast();
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<ExamDetail>(`/api/teacher/exams/${id}`);
      if (cancelled) return;
      if (!r.ok) {
        setLoaded({ key: reload, error: errorText(r.error) });
        return;
      }
      const latest = r.data.versions[0];
      if (!latest) {
        setLoaded({ key: reload, exam: r.data, version: null });
        return;
      }
      const v = await api<ExamVersionDetail>(`/api/teacher/exams/${id}/versions/${latest.id}`);
      if (cancelled) return;
      setLoaded({ key: reload, exam: r.data, version: v.ok ? v.data : null, versionError: v.ok ? undefined : errorText(v.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [id, reload]);

  async function act(path: string, body: unknown, okText: string) {
    setBusy(true);
    setDialogError("");
    const r = await api(path, { method: "POST", body });
    setBusy(false);
    if (!r.ok) return fail(r.error);
    setDialog(null);
    toast.success(okText);
    setReload((n) => n + 1);
  }

  function fail(error: ApiFailure) {
    const text = errorText(error);
    setDialog(null);
    toast.error(text);
    // 409: someone already decided or the teacher withdrew; show the latest state.
    if (error.code === "CONFLICT") setReload((n) => n + 1);
    else if (dialog === "return") setDialogError(text);
  }

  if (!loaded) return <LoadingState />;
  if (!loaded.exam) {
    return (
      <div>
        <PageHeader title="ตรวจข้อสอบ" />
        <ErrorState message={loaded.error ?? "โหลดข้อสอบไม่ได้"} onRetry={() => setReload((n) => n + 1)} />
      </div>
    );
  }
  const exam = loaded.exam;
  const status = EXAM_STATUS[exam.status];
  const pending = exam.status === "pending_approval";

  return (
    <div className="space-y-4">
      <p>
        <Link href="/admin/exams" className="inline-flex min-h-11 items-center text-brand-700 hover:underline">← กลับไปอนุมัติและตารางสอบ</Link>
      </p>
      <PageHeader
        title={exam.title}
        description={`ครู: ${exam.created_by_name ?? "—"} · รายวิชา: ${exam.subject ? `${exam.subject.code} ${exam.subject.name}` : "—"}`}
        actions={
          <>
            <Badge tone={badgeTone(status.tone)}>{status.label}</Badge>
            {exam.status === "approved" || exam.status === "closed" || exam.status === "cancelled" ? (
              <LinkButton href={`/teacher/exams/${exam.id}/monitor`} variant="secondary">ควบคุมการสอบ</LinkButton>
            ) : null}
            {exam.status === "approved" ? (
              <Button variant="dangerOutline" onClick={() => setDialog("reopen")}>ยกเลิกการอนุมัติ</Button>
            ) : null}
          </>
        }
      />
      {loaded.error ? <Alert tone="error">{loaded.error}</Alert> : null}
      <ExamInfoCard exam={exam} />
      {loaded.versionError ? (
        <ErrorState message={loaded.versionError} onRetry={() => setReload((n) => n + 1)} />
      ) : loaded.version ? (
        <VersionPaper version={loaded.version} />
      ) : (
        <Alert tone="pending">ข้อสอบนี้ยังไม่เคยถูกส่งขออนุมัติ จึงยังไม่มีฉบับที่ตรวจได้</Alert>
      )}
      <ExamPolicyCard examId={exam.id} />
      <VersionHistory versions={exam.versions} />

      {pending ? (
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-line bg-surface/95 px-4 py-3 shadow-lg backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
            <p className="text-sm text-ink-muted sm:mr-auto">พิจารณาข้อสอบฉบับที่ส่งมาข้างต้น</p>
            <Button variant="dangerOutline" icon="close" onClick={() => { setDialogError(""); setDialog("return"); }}>ส่งกลับให้ครูแก้ไข</Button>
            <Button icon="check" onClick={() => setDialog("approve")}>อนุมัติข้อสอบ</Button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={dialog === "approve"}
        tone="primary"
        title="อนุมัติข้อสอบ"
        message="เมื่ออนุมัติแล้ว นักเรียนในห้องที่กำหนดจะเห็นข้อสอบนี้ในตารางสอบ"
        confirmLabel="ยืนยันอนุมัติ"
        busy={busy}
        onConfirm={() => act(`/api/admin/exams/${id}/review`, { decision: "approve" }, "อนุมัติข้อสอบแล้ว")}
        onCancel={() => setDialog(null)}
      />
      <ReturnDialog
        open={dialog === "return"}
        busy={busy}
        error={dialogError}
        onConfirm={(note) => act(`/api/admin/exams/${id}/review`, { decision: "return", note }, "ส่งกลับให้ครูแก้ไขแล้ว")}
        onCancel={() => setDialog(null)}
      />
      <ConfirmDialog
        open={dialog === "reopen"}
        title="ยกเลิกการอนุมัติ"
        message="นักเรียนจะไม่เห็นข้อสอบนี้ในตารางสอบอีก และครูต้องแก้ไขแล้วส่งขออนุมัติใหม่"
        confirmLabel="ยกเลิกการอนุมัติ"
        busy={busy}
        onConfirm={() => act(`/api/teacher/exams/${id}/reopen`, undefined, "ยกเลิกการอนุมัติแล้ว")}
        onCancel={() => setDialog(null)}
      />
    </div>
  );
}
