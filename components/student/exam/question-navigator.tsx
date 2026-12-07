"use client";

import { Button } from "@/components/ui/button";

export function QuestionNavigator({
  count,
  currentIndex,
  answered,
  flagged,
  open,
  onClose,
  onSelect,
  disabled,
}: {
  count: number;
  currentIndex: number;
  answered: boolean[];
  flagged: boolean[];
  /** Phones and small tablets: the list opens as a bottom sheet. From 1024px it is a sidebar. */
  open: boolean;
  onClose: () => void;
  onSelect: (index: number) => void;
  disabled: boolean;
}) {
  return (
    <>
      {open ? <div className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden" onClick={onClose} aria-hidden="true" /> : null}
      <div
        className={`${
          open ? "fixed inset-x-0 bottom-0 z-50 max-h-[75vh] overflow-y-auto rounded-t-2xl shadow-xl" : "hidden"
        } border border-line bg-surface p-4 lg:static lg:z-auto lg:block lg:max-h-none lg:overflow-visible lg:rounded-xl lg:shadow-xs`}
      >
        <div className="mb-3 flex items-center justify-between lg:hidden">
          <p className="font-semibold text-ink">ข้อทั้งหมด</p>
          <Button variant="secondary" size="sm" className="min-h-11" onClick={onClose}>
            ปิด
          </Button>
        </div>
        <nav aria-label="รายการข้อสอบ">
          <ol className="grid grid-cols-5 gap-2 sm:grid-cols-8 lg:grid-cols-5">
            {Array.from({ length: count }, (_, i) => {
              const isAnswered = answered[i];
              const isFlagged = flagged[i];
              const isCurrent = i === currentIndex;
              return (
                <li key={i}>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`ข้อ ${i + 1} ${isAnswered ? "ตอบแล้ว" : "ยังไม่ได้ตอบ"}${isFlagged ? " ทำเครื่องหมายไว้" : ""}`}
                    aria-current={isCurrent ? "step" : undefined}
                    onClick={() => {
                      onSelect(i);
                      onClose();
                    }}
                    className={`relative flex size-11 w-full items-center justify-center rounded-lg border text-base font-medium tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 ${
                      isAnswered ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-surface text-ink hover:bg-slate-50"
                    } ${isCurrent ? "ring-2 ring-offset-2 ring-brand-500" : ""}`}
                  >
                    {i + 1}
                    {isFlagged ? (
                      <span aria-hidden="true" className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-pending-700 text-[10px] leading-none text-white">
                        ⚑
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>
        <ul className="mt-4 space-y-1 text-sm text-ink-muted" aria-label="คำอธิบายสัญลักษณ์">
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="size-4 rounded border border-brand-700 bg-brand-700" /> ตอบแล้ว
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="size-4 rounded border border-slate-300 bg-surface" /> ยังไม่ตอบ
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="flex size-4 items-center justify-center rounded-full bg-pending-700 text-[10px] text-white">⚑</span> ทำเครื่องหมายไว้
          </li>
          <li className="flex items-center gap-2">
            <span aria-hidden="true" className="size-4 rounded border border-slate-300 ring-2 ring-brand-500 ring-offset-1" /> ข้อที่กำลังทำ
          </li>
        </ul>
      </div>
    </>
  );
}
