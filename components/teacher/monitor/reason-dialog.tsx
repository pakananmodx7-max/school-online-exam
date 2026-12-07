"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { inputCls, labelCls } from "@/components/ui/styles";
import { TextField } from "@/components/ui/field";
import { Alert } from "@/components/ui/states";
import { Modal } from "./modal";

/** Dialog with a mandatory reason (min 3 characters) and an optional minutes field. */
export function ReasonDialog({
  title,
  message,
  confirmLabel,
  tone = "primary",
  withMinutes,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  tone?: "primary" | "danger";
  withMinutes?: boolean;
  busy: boolean;
  error: string;
  onConfirm: (v: { reason: string; minutes: number }) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  const [minutes, setMinutes] = useState("10");
  const m = Number(minutes);
  const minutesOk = !withMinutes || (Number.isInteger(m) && m >= 1 && m <= 180);
  const reasonOk = reason.trim().length >= 3;
  return (
    <Modal title={title} onClose={onClose} busy={busy}>
      <div className="space-y-3">
        <div className="text-sm text-ink-muted">{message}</div>
        {withMinutes ? (
          <TextField
            id="extend-minutes"
            label="จำนวนนาทีที่เพิ่ม"
            type="number"
            inputMode="numeric"
            min={1}
            max={180}
            value={minutes}
            onChange={(e) => setMinutes(e.target.value)}
            hint="1 ถึง 180 นาที"
          />
        ) : null}
        <div>
          <label htmlFor="reason-text" className={labelCls}>
            เหตุผล
          </label>
          <textarea
            id="reason-text"
            rows={3}
            maxLength={500}
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={`${inputCls} py-2`}
            aria-describedby="reason-hint"
          />
          <p id="reason-hint" className="mt-1 text-sm text-ink-muted">
            ต้องระบุเหตุผลอย่างน้อย 3 ตัวอักษร เหตุผลจะถูกบันทึกไว้
          </p>
        </div>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <div className="flex justify-end">
          <Button
            variant={tone}
            busy={busy}
            busyLabel="กำลังดำเนินการ…"
            disabled={!reasonOk || !minutesOk}
            onClick={() => onConfirm({ reason: reason.trim(), minutes: m })}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
