"use client";

import { btnSecondary } from "./ui";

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
      className="mt-4 rounded-lg border-2 border-amber-400 bg-amber-50 p-4"
    >
      <h2 className="font-semibold text-amber-900">{title}</h2>
      <p className="mt-2 text-sm text-amber-900">
        รหัสผ่านชั่วคราว: <code className="rounded bg-white px-2 py-1 text-lg font-bold tracking-wider">{password}</code>
      </p>
      <p className="mt-2 text-sm font-medium text-amber-900">
        รหัสผ่านนี้จะแสดงเพียงครั้งเดียว และจะไม่แสดงอีก กรุณาจดบันทึกหรือแจ้งผู้ใช้ก่อนปิดแผงนี้
      </p>
      <button type="button" className={`${btnSecondary} mt-3`} onClick={onDismiss}>
        ปิด (บันทึกรหัสผ่านแล้ว)
      </button>
    </section>
  );
}
