"use client";

import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";

/** Shown once after a password is created or reset. The value lives only in the caller's React state. */
export function TempPasswordPanel({
  title,
  password,
  onDismiss,
}: {
  title: string;
  password: string;
  onDismiss: () => void;
}) {
  return (
    <section
      role="status"
      aria-label="รหัสผ่านชั่วคราว"
      className="rounded-xl border-2 border-pending-500 bg-pending-50 p-4 text-pending-800 sm:p-5"
    >
      <h2 className="flex items-start gap-2 text-lg font-semibold">
        <Icon name="key" className="mt-1 size-5" />
        <span className="min-w-0">{title}</span>
      </h2>
      <p className="mt-3 text-sm">รหัสผ่านชั่วคราว:</p>
      <code className="mt-1 block select-all break-all rounded-lg border border-pending-200 bg-surface px-4 py-3 font-mono text-2xl font-bold tracking-wider text-ink sm:text-3xl">
        {password}
      </code>
      <p className="mt-3 text-sm font-medium">
        รหัสผ่านนี้จะแสดงเพียงครั้งเดียว และจะไม่แสดงอีก กรุณาจดบันทึกหรือแจ้งผู้ใช้ก่อนปิดแผงนี้
      </p>
      <Button variant="secondary" className="mt-4" onClick={onDismiss}>
        ปิด (บันทึกรหัสผ่านแล้ว)
      </Button>
    </section>
  );
}
