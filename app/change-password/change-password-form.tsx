"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Alert } from "@/components/ui/states";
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

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4">
      <TextField id="current" label="รหัสผ่านปัจจุบัน" type="password" autoComplete="current-password" required
        value={current} onChange={(e) => setCurrent(e.target.value)} />
      <TextField id="next" label="รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)" type="password" autoComplete="new-password" required
        value={next} onChange={(e) => setNext(e.target.value)} />
      <TextField id="confirm" label="ยืนยันรหัสผ่านใหม่" type="password" autoComplete="new-password" required
        value={confirm} onChange={(e) => setConfirm(e.target.value)} />
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button type="submit" size="lg" className="w-full" busy={busy} busyLabel="กำลังบันทึก…">
        บันทึกรหัสผ่านใหม่
      </Button>
    </form>
  );
}
