"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { ExamTimer } from "./exam-timer";

export function LockScreen({
  remainingMs,
  unlocksUsed,
  maxUnlocks,
  onUnlock,
}: {
  remainingMs: number | null;
  unlocksUsed: number;
  maxUnlocks: number;
  /** Resolves to an error message, or null on success. */
  onUnlock: (code: string) => Promise<string | null>;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, []);

  const submit = async () => {
    if (busy) return;
    if (!/^[0-9]{6}$/.test(code)) {
      setError("กรุณากรอกรหัส 6 หลัก");
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    const message = await onUnlock(code);
    setBusy(false);
    if (message) {
      setError(message);
      setCode("");
      input.current?.focus();
    }
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-pending-50 p-4">
      <section
        role="alertdialog"
        aria-label="ข้อสอบถูกล็อก"
        aria-describedby="lock-desc"
        className="w-full max-w-lg rounded-2xl border border-pending-200 bg-surface p-5 shadow-lg sm:p-8"
      >
        <div className="flex items-start gap-3">
          <Icon name="key" className="mt-1 size-7 shrink-0 text-pending-700" />
          <h1 className="min-w-0 break-words text-2xl font-semibold text-ink">ข้อสอบถูกล็อก เพราะมีการออกจากหน้าสอบ</h1>
        </div>
        <div id="lock-desc" className="mt-4 space-y-1 text-base text-ink">
          <p>คำตอบที่บันทึกไว้ยังอยู่ครบ</p>
          <p>เวลาสอบยังเดินอยู่</p>
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
          <span className="text-sm text-ink-muted">เวลาที่เหลือ</span>
          <ExamTimer remainingMs={remainingMs} />
        </div>
        <p className="mt-3 text-base font-medium text-ink">
          ปลดล็อกแล้ว <span className="tabular-nums">{unlocksUsed}</span> จาก <span className="tabular-nums">{maxUnlocks}</span> ครั้ง
        </p>

        <form
          className="mt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label htmlFor="unlock-code" className="block text-base font-medium text-ink">
            รหัสปลดล็อกจากครู
          </label>
          <input
            ref={input}
            id="unlock-code"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            maxLength={6}
            value={code}
            disabled={busy}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? "unlock-error" : undefined}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            className="mt-1 block min-h-14 w-full rounded-lg border border-slate-300 bg-surface px-3 text-center font-mono text-3xl tracking-[0.4em] tabular-nums focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
          />
          {error ? (
            <p id="unlock-error" role="alert" className="mt-2 text-base font-medium text-danger-700">
              {error}
            </p>
          ) : null}
          <Button type="submit" size="lg" className="mt-4 w-full" busy={busy} busyLabel="กำลังตรวจรหัส…">
            ปลดล็อก
          </Button>
        </form>
        <p className="mt-4 text-center text-base text-ink-muted">ยกมือแจ้งครูคุมสอบเพื่อขอรหัส</p>
      </section>
    </main>
  );
}
