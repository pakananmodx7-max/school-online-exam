"use client";

import { useState, type FormEvent } from "react";
import { api, errorText, hardNavigate } from "@/lib/client/api";

export function ChangePasswordForm() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (next.length < 8) return setError("รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัวอักษร");
    if (next !== confirm) return setError("รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน");
    if (next === current) return setError("รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสผ่านเดิม");
    setBusy(true);
    setError("");
    const result = await api<{ changed: boolean }>("/api/auth/password", {
      body: { current_password: current, new_password: next },
    });
    if (result.ok) {
      hardNavigate("/");
      return;
    }
    setError(result.error.code === "INVALID_CREDENTIALS" ? "รหัสผ่านปัจจุบันไม่ถูกต้อง" : errorText(result.error));
    setBusy(false);
  }

  const field = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200";

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4">
      <div>
        <label htmlFor="current" className="block text-sm font-medium">รหัสผ่านปัจจุบัน</label>
        <input id="current" type="password" autoComplete="current-password" required value={current}
          onChange={(e) => setCurrent(e.target.value)} className={field} />
      </div>
      <div>
        <label htmlFor="next" className="block text-sm font-medium">รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)</label>
        <input id="next" type="password" autoComplete="new-password" required value={next}
          onChange={(e) => setNext(e.target.value)} className={field} />
      </div>
      <div>
        <label htmlFor="confirm" className="block text-sm font-medium">ยืนยันรหัสผ่านใหม่</label>
        <input id="confirm" type="password" autoComplete="new-password" required value={confirm}
          onChange={(e) => setConfirm(e.target.value)} className={field} />
      </div>
      {error ? <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      <button type="submit" disabled={busy}
        className="w-full rounded-md bg-blue-700 px-3 py-2 font-medium text-white hover:bg-blue-800 disabled:opacity-60">
        {busy ? "กำลังบันทึก…" : "บันทึกรหัสผ่านใหม่"}
      </button>
    </form>
  );
}
