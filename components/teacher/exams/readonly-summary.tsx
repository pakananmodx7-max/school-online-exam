"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { formatDateTime } from "@/lib/exams/labels";
import type { ExamDetail } from "@/lib/exams/types";
import { Button, LinkButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Card } from "@/components/ui/layout";
import { Alert } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { AnswerKeyList } from "./answer-key";
import { examKeyItems } from "./key-items";

export function ReadOnlySummary({ exam, onReopened }: { exam: ExamDetail; onReopened: () => Promise<void> }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function reopen() {
    setBusy(true);
    setError("");
    const r = await api(`/api/teacher/exams/${exam.id}/reopen`, { method: "POST", body: {} });
    setBusy(false);
    setConfirm(false);
    if (!r.ok) {
      setError(errorText(r.error));
      return;
    }
    toast.success("ถอนกลับมาเป็นฉบับร่างแล้ว แก้ไขได้ทันที");
    await onReopened();
  }

  const approved = exam.status === "approved";
  return (
    <div className="space-y-4">
      {exam.status === "pending_approval" ? (
        <Alert tone="pending">
          <strong>รอฝ่ายวิชาการอนุมัติ</strong> — ตอนนี้แก้ไขไม่ได้ หากต้องการแก้ไขให้ถอนกลับมาแก้ไข
        </Alert>
      ) : approved ? (
        <Alert tone="success">
          <strong>อนุมัติแล้ว</strong> — นักเรียนในห้องที่กำหนดจะเห็นข้อสอบตามกำหนดเวลา
        </Alert>
      ) : (
        <Alert tone="info">ข้อสอบนี้ปิดการสอบแล้ว แก้ไขไม่ได้</Alert>
      )}
      {exam.status === "approved" || exam.status === "closed" || exam.status === "cancelled" ? (
        <div>
          <LinkButton href={`/teacher/exams/${exam.id}/monitor`} icon="shield">
            ควบคุมการสอบ
          </LinkButton>
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}

      <Card
        title="รายละเอียดข้อสอบ"
        actions={
          exam.can_reopen ? (
            <Button variant="dangerOutline" onClick={() => setConfirm(true)}>
              ถอนกลับมาแก้ไข
            </Button>
          ) : null
        }
      >
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <Row k="ชื่อข้อสอบ" v={exam.title} />
          <Row k="รายวิชา" v={exam.subject ? `${exam.subject.code} ${exam.subject.name}` : "—"} />
          <Row k="ผู้สร้าง" v={exam.is_mine ? "ฉัน" : (exam.created_by_name ?? "—")} />
          <Row k="ห้องเรียน" v={exam.classrooms.length ? exam.classrooms.map((c) => c.name).join(", ") : "—"} />
          <Row k="เปิดสอบ" v={formatDateTime(exam.opens_at)} />
          <Row k="ปิดสอบ" v={formatDateTime(exam.closes_at)} />
          <Row k="เวลาทำข้อสอบ" v={exam.duration_minutes ? `${exam.duration_minutes} นาที` : "—"} />
          <Row k="จำนวนข้อ / คะแนนรวม" v={`${exam.items.length} ข้อ / ${exam.total_points} คะแนน`} />
          <Row k="สลับลำดับข้อ / ตัวเลือก" v={`${exam.shuffle_questions ? "สลับข้อ" : "ไม่สลับข้อ"} / ${exam.shuffle_options ? "สลับตัวเลือก" : "ไม่สลับตัวเลือก"}`} />
          <Row k="แสดงผลคะแนน" v={exam.result_visibility === "total" ? "คะแนนรวมเท่านั้น" : "คะแนนรวมและคะแนนรายข้อ"} />
          <Row k="เวลาประกาศผล" v={exam.results_release_at ? formatDateTime(exam.results_release_at) : "เมื่อครู/ฝ่ายวิชาการประกาศ"} />
          {exam.instructions ? (
            <div className="min-w-0 sm:col-span-2">
              <dt className="text-ink-muted">คำชี้แจง</dt>
              <dd className="whitespace-pre-wrap break-words">{exam.instructions}</dd>
            </div>
          ) : null}
        </dl>
      </Card>

      <Card title="ข้อสอบและเฉลย">
        <AnswerKeyList items={examKeyItems(exam)} />
      </Card>

      <ConfirmDialog
        open={confirm}
        title="ถอนกลับมาแก้ไข?"
        message={
          approved
            ? "การอนุมัติจะถูกยกเลิก นักเรียนจะไม่เห็นข้อสอบนี้ และต้องส่งขออนุมัติใหม่อีกครั้ง"
            : "ข้อสอบจะกลับเป็นฉบับร่างและแก้ไขได้ และต้องส่งขออนุมัติใหม่อีกครั้ง"
        }
        confirmLabel="ยืนยันถอนกลับ"
        busy={busy}
        onConfirm={reopen}
        onCancel={() => setConfirm(false)}
      />
    </div>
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
