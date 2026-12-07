"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { api, errorText } from "@/lib/client/api";
import type { Lookups } from "@/lib/exams/types";
import { Button, LinkButton } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { Card, PageHeader } from "@/components/ui/layout";
import { inputCls, labelCls } from "@/components/ui/styles";
import { Alert, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";

type Loaded = { key: number; lookups?: Lookups; error?: string };

export function NewExamForm() {
  const router = useRouter();
  const toast = useToast();
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [title, setTitle] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [instructions, setInstructions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<Lookups>("/api/teacher/lookups");
      if (cancelled) return;
      setLoaded(r.ok ? { key: reload, lookups: r.data } : { key: reload, error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const loading = loaded?.key !== reload;
  const subjects = loaded?.lookups?.subjects;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const r = await api<{ id: string }>("/api/teacher/exams", {
      body: { title: title.trim(), subject_id: subjectId, instructions: instructions.trim() || null },
    });
    if (!r.ok) {
      setBusy(false);
      setError(errorText(r.error));
      return;
    }
    toast.success("สร้างข้อสอบแล้ว ต่อไปเลือกข้อสอบเข้าชุด");
    router.push(`/teacher/exams/${r.data.id}`);
  }

  return (
    <div className="space-y-4">
      <PageHeader title="สร้างข้อสอบใหม่" description="กรอกข้อมูลเบื้องต้น แล้วไปเลือกข้อสอบและกำหนดเวลาในขั้นตอนถัดไป" />
      {loading && !subjects ? <LoadingState /> : null}
      {!loading && loaded?.error ? <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} /> : null}
      {subjects && subjects.length === 0 ? (
        <EmptyState icon="book" title="ยังไม่มีรายวิชาในระบบ" description="กรุณาแจ้งฝ่ายวิชาการให้เพิ่มรายวิชาก่อน" />
      ) : null}
      {subjects && subjects.length > 0 ? (
        <Card>
          <form onSubmit={submit} className="max-w-2xl space-y-4" aria-label="ข้อมูลข้อสอบใหม่">
            <TextField
              id="new-title"
              label="ชื่อข้อสอบ"
              required
              maxLength={200}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <SelectField id="new-subject" label="รายวิชา" required value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">เลือกรายวิชา</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} {s.name}
                </option>
              ))}
            </SelectField>
            <div>
              <label htmlFor="new-instructions" className={labelCls}>
                คำชี้แจง (ไม่บังคับ)
              </label>
              <textarea
                id="new-instructions"
                rows={4}
                maxLength={5000}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className={`${inputCls} py-2`}
              />
            </div>
            {error ? <Alert tone="error">{error}</Alert> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" busy={busy} disabled={!title.trim() || !subjectId} busyLabel="กำลังสร้าง…">
                สร้างและไปต่อ
              </Button>
              <LinkButton href="/teacher/exams" variant="secondary">
                ยกเลิก
              </LinkButton>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
