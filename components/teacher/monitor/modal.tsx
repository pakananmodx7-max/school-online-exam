"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

/** Native <dialog> shown while mounted: focus trapped, Esc closes. Render it conditionally. */
export function Modal({
  title,
  onClose,
  busy,
  wide,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      className={`m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] ${wide ? "max-w-2xl" : "max-w-md"} rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-slate-900/50`}
    >
      <div className="p-5 sm:p-6">
        <h2 id={titleId} className="break-words text-lg font-semibold">
          {title}
        </h2>
        <div className="mt-3">{children}</div>
        <div className="mt-6 flex justify-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            ปิด
          </Button>
        </div>
      </div>
    </dialog>
  );
}
