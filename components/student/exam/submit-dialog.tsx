"use client";

import { ConfirmDialog } from "@/components/ui/confirm-dialog";

function NumberLinks({ numbers, onJump }: { numbers: number[]; onJump: (index: number) => void }) {
  return (
    <span className="inline-flex flex-wrap gap-1.5 align-middle">
      {numbers.map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onJump(n - 1)}
          aria-label={`ไปที่ข้อ ${n}`}
          className="min-h-9 min-w-9 rounded-md border border-brand-200 bg-brand-50 px-2 text-sm font-medium tabular-nums text-brand-800 hover:bg-brand-100"
        >
          {n}
        </button>
      ))}
    </span>
  );
}

export function SubmitDialog({
  open,
  total,
  unanswered,
  flagged,
  busy,
  error,
  onJump,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  total: number;
  /** 1-based question numbers */
  unanswered: number[];
  flagged: number[];
  busy: boolean;
  error: string | null;
  onJump: (index: number) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title="ส่งข้อสอบ"
      tone="primary"
      confirmLabel="ยืนยันส่งข้อสอบ"
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
      message={
        <div className="space-y-3 text-base text-ink">
          <p>
            ตอบแล้ว <strong className="tabular-nums">{total - unanswered.length}</strong> ข้อ · ยังไม่ได้ตอบ{" "}
            <strong className="tabular-nums">{unanswered.length}</strong> ข้อ
          </p>
          {unanswered.length > 0 ? (
            <div>
              <p className="mb-1 text-sm text-ink-muted">ข้อที่ยังไม่ได้ตอบ (กดเพื่อกลับไปทำ)</p>
              <NumberLinks numbers={unanswered} onJump={onJump} />
            </div>
          ) : null}
          {flagged.length > 0 ? (
            <div>
              <p className="mb-1 text-sm text-ink-muted">ข้อที่ทำเครื่องหมายไว้</p>
              <NumberLinks numbers={flagged} onJump={onJump} />
            </div>
          ) : null}
          <p className="font-medium text-danger-800">เมื่อส่งแล้วจะกลับมาแก้ไขไม่ได้</p>
          {error ? (
            <p role="alert" className="rounded-lg border border-pending-200 bg-pending-50 px-3 py-2 text-sm text-pending-800">
              {error}
            </p>
          ) : null}
        </div>
      }
    />
  );
}
