"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { hintCls, inputCls, labelCls } from "@/components/ui/styles";

const MAX = 2000;

/** Dialog with a required reason; the confirm button stays disabled until at least 3 characters are typed. */
export function ReturnDialog({
  open,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  busy: boolean;
  error: string;
  onConfirm: (note: string) => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const trimmed = note.trim();
  const valid = trimmed.length >= 3 && trimmed.length <= MAX;

  return (
    <dialog
      ref={ref}
      aria-labelledby="return-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-slate-900/50"
    >
      <form
        className="p-5 sm:p-6"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !busy) onConfirm(trimmed);
        }}
      >
        <h2 id="return-title" className="text-lg font-semibold">ส่งกลับให้ครูแก้ไข</h2>
        <p className="mt-2 text-ink-muted">ครูจะเห็นเหตุผลนี้ แล้วแก้ไขข้อสอบและส่งขออนุมัติใหม่</p>
        <label htmlFor="return-note" className={`${labelCls} mt-4`}>เหตุผลที่ส่งกลับ</label>
        <textarea
          id="return-note"
          rows={5}
          required
          maxLength={MAX}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-describedby="return-note-hint"
          className={`${inputCls} py-2`}
        />
        <p id="return-note-hint" className={`${hintCls} flex justify-between gap-2`}>
          <span>ระบุอย่างน้อย 3 ตัวอักษร เช่น ข้อใดต้องแก้ และแก้อย่างไร</span>
          <span className="tabular-nums">{note.length}/{MAX}</span>
        </p>
        {error ? <p role="alert" className="mt-2 text-sm text-danger-700">{error}</p> : null}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onCancel} disabled={busy}>ยกเลิก</Button>
          <Button type="submit" variant="danger" disabled={!valid} busy={busy} busyLabel="กำลังส่งกลับ…">ยืนยันส่งกลับ</Button>
        </div>
      </form>
    </dialog>
  );
}
