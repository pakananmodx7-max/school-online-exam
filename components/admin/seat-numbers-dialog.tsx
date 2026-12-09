"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorReason, errorText } from "@/lib/client/api";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Alert } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";

export type SeatMember = { id: string; full_name: string; student_code: string | null; seat_no: number | null };

/** Whole-classroom seat number editor: one request saves every student. Mount it only while open. */
export function SeatNumbersDialog({
  classroomId,
  classroomName,
  members,
  onClose,
  onSaved,
}: {
  classroomId: string;
  classroomName: string;
  members: SeatMember[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const ref = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(members.map((m) => [m.id, m.seat_no == null ? "" : String(m.seat_no)])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const problems = useMemo(() => {
    const count = new Map<string, number>();
    for (const v of Object.values(values)) {
      const t = v.trim();
      if (t) count.set(String(Number(t)), (count.get(String(Number(t))) ?? 0) + 1);
    }
    const out: Record<string, string> = {};
    for (const m of members) {
      const t = (values[m.id] ?? "").trim();
      if (!t) continue;
      const n = Number(t);
      if (!Number.isInteger(n) || n < 1 || n > 999) out[m.id] = "เลขที่ต้องเป็นจำนวนเต็ม 1–999";
      else if ((count.get(String(n)) ?? 0) > 1) out[m.id] = "เลขที่ซ้ำกัน";
    }
    return out;
  }, [values, members]);
  const hasProblem = Object.keys(problems).length > 0;

  function autoNumber() {
    const sorted = [...members].sort((a, b) => (a.student_code ?? "").localeCompare(b.student_code ?? "", undefined, { numeric: true }));
    setValues(Object.fromEntries(sorted.map((m, i) => [m.id, String(i + 1)])));
    setError("");
  }

  async function save() {
    if (busy || hasProblem) return;
    setBusy(true);
    setError("");
    const seats = members.map((m) => {
      const t = (values[m.id] ?? "").trim();
      return { student_id: m.id, seat_no: t ? Number(t) : null };
    });
    const r = await api(`/api/admin/classrooms/${classroomId}/seats`, { method: "PUT", body: { seats } });
    setBusy(false);
    if (!r.ok) {
      setError(
        errorReason(r.error) === "SEAT_DUPLICATE"
          ? "เลขที่ซ้ำกับนักเรียนคนอื่นในห้องนี้ ยังไม่ได้บันทึก"
          : errorText(r.error),
      );
      return;
    }
    toast.success("บันทึกเลขที่แล้ว");
    onSaved();
    onClose();
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby="seat-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl flex-col rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-slate-900/50"
    >
      <div className="flex min-h-0 flex-1 flex-col p-5 sm:p-6">
        <h2 id="seat-dialog-title" className="text-lg font-semibold break-words">
          กำหนดเลขที่: {classroomName}
        </h2>
        <p className="mt-1 text-sm text-ink-muted">เว้นว่างไว้หากนักเรียนยังไม่มีเลขที่ เลขที่ต้องไม่ซ้ำกันภายในห้อง</p>
        <div className="mt-3">
          <Button variant="secondary" size="sm" onClick={autoNumber} disabled={busy}>
            เรียงเลขที่ตามรหัสนักเรียน
          </Button>
        </div>
        {error ? (
          <div className="mt-3">
            <Alert tone="error">{error}</Alert>
          </div>
        ) : null}
        <ul className="mt-3 min-h-0 flex-1 divide-y divide-line overflow-y-auto rounded-lg border border-line">
          {members.map((m) => (
            <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_7rem] items-start gap-3 px-3 py-2">
              <div className="min-w-0 break-words pt-1">
                <div className="text-sm text-ink-muted">{m.student_code ?? "-"}</div>
                <div>{m.full_name}</div>
              </div>
              <TextField
                id={`seat-${m.id}`}
                label={`เลขที่ของ ${m.full_name}`}
                type="number"
                inputMode="numeric"
                min={1}
                max={999}
                step={1}
                value={values[m.id] ?? ""}
                error={problems[m.id]}
                onChange={(e) => setValues({ ...values, [m.id]: e.target.value })}
                className="[&>label]:sr-only"
              />
            </li>
          ))}
        </ul>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            ยกเลิก
          </Button>
          <Button onClick={save} busy={busy} busyLabel="กำลังบันทึก…" disabled={hasProblem}>
            บันทึกเลขที่
          </Button>
        </div>
      </div>
    </dialog>
  );
}
