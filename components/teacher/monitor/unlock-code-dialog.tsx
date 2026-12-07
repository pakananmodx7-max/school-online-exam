"use client";

import type { IssuedCode, MonitorStudent } from "@/lib/exams/types";
import { Alert } from "@/components/ui/states";
import { Modal } from "./modal";
import { clockIso, countdown } from "./time";

export function UnlockCodeDialog({
  student,
  issued,
  now,
  onClose,
}: {
  student: MonitorStudent;
  issued: IssuedCode;
  now: number;
  onClose: () => void;
}) {
  const left = (new Date(issued.expires_at).getTime() - now) / 1000;
  const last = issued.unlocks_used + 1 >= issued.max_unlocks;
  return (
    <Modal title="รหัสปลดล็อก" onClose={onClose}>
      <p className="break-words text-sm text-ink-muted">
        {student.full_name} ({student.student_code}) · {student.classroom}
      </p>
      <div className="my-4 rounded-xl border border-brand-200 bg-brand-50 px-3 py-5 text-center">
        <p
          data-testid="unlock-code"
          className="font-mono text-5xl font-bold tracking-[0.3em] text-brand-900 sm:text-6xl"
          style={{ paddingLeft: "0.3em" }}
        >
          {issued.code}
        </p>
      </div>
      <p className="text-center text-sm" aria-live="off">
        ใช้ได้ครั้งเดียว หมดอายุ {clockIso(issued.expires_at)}{" "}
        {left > 0 ? (
          <span className="font-semibold tabular-nums">(เหลือ {countdown(left)})</span>
        ) : (
          <span className="font-semibold text-danger-700">(หมดอายุแล้ว)</span>
        )}
      </p>
      <p className="mt-1 text-center text-sm text-ink-muted">
        ปลดล็อกไปแล้ว {issued.unlocks_used} จาก {issued.max_unlocks} ครั้ง
      </p>
      <div className="mt-3 space-y-2">
        {last ? (
          <Alert tone="pending">นี่เป็นการปลดล็อกครั้งสุดท้าย หากออกจากหน้าสอบอีก การสอบจะถูกระงับ</Alert>
        ) : null}
        <Alert tone="info">
          รหัสนี้จะแสดงอีกไม่ได้หลังปิดหน้าต่างนี้ หากออกรหัสใหม่ รหัสเดิมจะใช้ไม่ได้ทันที
        </Alert>
      </div>
    </Modal>
  );
}
