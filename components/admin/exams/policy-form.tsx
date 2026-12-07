"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SelectField, TextField } from "@/components/ui/field";
import { Alert, ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { api, errorText } from "@/lib/client/api";
import type { ExamPolicy } from "@/lib/exams/types";

type Loaded = { key: number; policy?: ExamPolicy; error?: string };
type Draft = { max_unlocks: string; ttl: string; issuers: ExamPolicy["unlock_issuers"]; fullscreen: boolean; gapAction: ExamPolicy["heartbeat_gap_action"]; gapSeconds: string };

const toDraft = (p: ExamPolicy): Draft => ({
  max_unlocks: String(p.max_unlocks),
  ttl: String(p.unlock_code_ttl_seconds),
  issuers: p.unlock_issuers,
  fullscreen: p.require_fullscreen,
  gapAction: p.heartbeat_gap_action,
  gapSeconds: String(p.heartbeat_gap_seconds),
});

const intIn = (v: string, min: number, max: number) => /^\d+$/.test(v.trim()) && Number(v) >= min && Number(v) <= max;

/** Mirrors policySchema in lib/validation/exam-schemas.ts. */
function validate(d: Draft) {
  const errors: { ttl?: string; gapSeconds?: string } = {};
  if (!intIn(d.ttl, 60, 900)) errors.ttl = "ต้องเป็นจำนวนเต็มระหว่าง 60–900 วินาที";
  if (!intIn(d.gapSeconds, 30, 600)) errors.gapSeconds = "ต้องเป็นจำนวนเต็มระหว่าง 30–600 วินาที";
  return errors;
}

export function PolicyForm({ endpoint }: { endpoint: string }) {
  const toast = useToast();
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<ExamPolicy>(endpoint);
      if (cancelled) return;
      if (r.ok) setDraft(toDraft(r.data));
      setLoaded(r.ok ? { key: reload, policy: r.data } : { key: reload, error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [endpoint, reload]);

  if (loaded?.key !== reload) return <LoadingState />;
  if (!loaded.policy || !draft) return <ErrorState message={loaded.error ?? "โหลดนโยบายไม่ได้"} onRetry={() => setReload((n) => n + 1)} />;

  const errors = validate(draft);
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setError("");
    if (Object.keys(errors).length === 0) setConfirming(true);
  }

  async function save() {
    if (!draft) return;
    setBusy(true);
    const body: ExamPolicy = {
      max_unlocks: Number(draft.max_unlocks),
      unlock_code_ttl_seconds: Number(draft.ttl),
      unlock_issuers: draft.issuers,
      require_fullscreen: draft.fullscreen,
      heartbeat_gap_action: draft.gapAction,
      heartbeat_gap_seconds: Number(draft.gapSeconds),
    };
    const r = await api<ExamPolicy>(endpoint, { method: "PUT", body });
    setBusy(false);
    setConfirming(false);
    if (!r.ok) {
      setError(errorText(r.error));
      return;
    }
    toast.success("บันทึกนโยบายแล้ว");
    setSubmitted(false);
    setReload((n) => n + 1);
  }

  const max = Number(draft.max_unlocks);
  return (
    <form onSubmit={onSubmit} noValidate aria-label="นโยบายปลดล็อก" className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          id="policy-max"
          label="จำนวนครั้งที่ปลดล็อกได้สูงสุด"
          value={draft.max_unlocks}
          onChange={(e) => set({ max_unlocks: e.target.value })}
          hint={max === 0 ? "ระงับการสอบทันทีที่พบเหตุการณ์แรก" : "เมื่อถูกล็อกครั้งถัดไปหลังใช้ครบ การสอบจะถูกระงับ"}
        >
          {[0, 1, 2, 3].map((n) => (
            <option key={n} value={n}>{n === 0 ? "0 ครั้ง (ระงับทันที)" : `${n} ครั้ง`}</option>
          ))}
        </SelectField>
        <TextField
          id="policy-ttl"
          label="อายุรหัสปลดล็อก (วินาที)"
          type="number"
          inputMode="numeric"
          min={60}
          max={900}
          step={1}
          value={draft.ttl}
          onChange={(e) => set({ ttl: e.target.value })}
          hint="60–900 วินาที"
          error={submitted ? errors.ttl : undefined}
        />
        <SelectField id="policy-issuers" label="ผู้ออกรหัสปลดล็อก" value={draft.issuers} onChange={(e) => set({ issuers: e.target.value as Draft["issuers"] })}>
          <option value="exam_staff">ครูผู้คุมสอบของข้อสอบ</option>
          <option value="admin_only">ฝ่ายวิชาการเท่านั้น</option>
        </SelectField>
        <div>
          <span className="block text-sm font-medium text-ink">บังคับเต็มจอ</span>
          <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-slate-300 bg-surface px-3">
            <input type="checkbox" role="switch" className="size-5 accent-brand-700" checked={draft.fullscreen} onChange={(e) => set({ fullscreen: e.target.checked })} />
            <span>{draft.fullscreen ? "บังคับ: ออกจากโหมดเต็มจอถือเป็นเหตุการณ์" : "ไม่บังคับเต็มจอ"}</span>
          </label>
        </div>
        <SelectField id="policy-gap-action" label="เมื่อขาดการเชื่อมต่อเกินกำหนด" value={draft.gapAction} onChange={(e) => set({ gapAction: e.target.value as Draft["gapAction"] })}>
          <option value="flag">บันทึกเหตุการณ์ไว้</option>
          <option value="lock">ล็อกข้อสอบ</option>
        </SelectField>
        <TextField
          id="policy-gap-seconds"
          label="ระยะเวลาที่ขาดการเชื่อมต่อ (วินาที)"
          type="number"
          inputMode="numeric"
          min={30}
          max={600}
          step={1}
          value={draft.gapSeconds}
          onChange={(e) => set({ gapSeconds: e.target.value })}
          hint="30–600 วินาที"
          error={submitted ? errors.gapSeconds : undefined}
        />
      </div>
      <Alert tone="info">กฎเหล่านี้เซิร์ฟเวอร์จะเป็นผู้ตรวจและบังคับใช้ระหว่างการสอบ จะมีผลเมื่อเปิดสอบ (ระบบสอบจะเปิดใช้งานในขั้นถัดไป)</Alert>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button type="submit" icon="check">บันทึกนโยบาย</Button>
      <ConfirmDialog
        open={confirming}
        tone="primary"
        title="บันทึกนโยบายปลดล็อก"
        message="ยืนยันการบันทึกนโยบายนี้หรือไม่ ค่าที่บันทึกจะใช้เมื่อเปิดสอบ"
        confirmLabel="ยืนยันบันทึก"
        busy={busy}
        onConfirm={save}
        onCancel={() => setConfirming(false)}
      />
    </form>
  );
}
