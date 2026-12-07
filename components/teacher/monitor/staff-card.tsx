"use client";

import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import type { ExamStaff } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Card } from "@/components/ui/layout";
import { Alert, ErrorState, LoadingState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";

type Duty = "proctor" | "grader";
type Pair = `${string}|${Duty}`;
const DUTY_TH = { owner: "เจ้าของข้อสอบ", proctor: "ผู้คุมสอบ", grader: "ผู้ตรวจข้อสอบ" } as const;

export function StaffCard({ examId }: { examId: string }) {
  const toast = useToast();
  const [data, setData] = useState<ExamStaff | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  const [draft, setDraft] = useState<Set<Pair>>(new Set());
  const [saved, setSaved] = useState<Set<Pair>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let alive = true;
    api<ExamStaff>(`/api/teacher/exams/${examId}/staff`).then((r) => {
      if (!alive) return;
      if (!r.ok) {
        setError(errorText(r.error));
        return;
      }
      const set = new Set<Pair>(r.data.staff.filter((s) => s.duty !== "owner").map((s) => `${s.teacher_id}|${s.duty as Duty}` as Pair));
      setError("");
      setData(r.data);
      setSaved(set);
      setDraft(new Set(set));
    });
    return () => {
      alive = false;
    };
  }, [examId, tries]);

  const names = useMemo(() => new Map((data?.teachers ?? []).map((t) => [t.id, t.full_name])), [data]);
  const dirty = draft.size !== saved.size || [...draft].some((p) => !saved.has(p));
  const owner = data?.staff.find((s) => s.duty === "owner");

  function toggle(id: string, duty: Duty) {
    const key = `${id}|${duty}` as Pair;
    setDraft((d) => {
      const n = new Set(d);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  }

  async function save() {
    setBusy(true);
    setSaveError("");
    const staff = [...draft].map((p) => {
      const [teacher_id, duty] = p.split("|");
      return { teacher_id, duty };
    });
    const r = await api(`/api/teacher/exams/${examId}/staff`, { method: "PUT", body: { staff } });
    setBusy(false);
    if (!r.ok) {
      setSaveError(errorText(r.error));
      return;
    }
    setSaved(new Set(draft));
    toast.success("บันทึกรายชื่อแล้ว");
  }

  const dutyList = (duty: Duty) => [...draft].filter((p) => p.endsWith(`|${duty}`)).map((p) => p.split("|")[0]);
  const matches = (data?.teachers ?? [])
    .filter((t) => t.id !== owner?.teacher_id && q.trim() && t.full_name.toLowerCase().includes(q.trim().toLowerCase()))
    .slice(0, 8);

  return (
    <Card title="ครูผู้คุมสอบและผู้ตรวจ" description="ผู้คุมสอบเห็นหน้านี้และออกรหัสปลดล็อกได้ ผู้ตรวจข้อสอบจะตรวจคำตอบข้อเขียน (จะใช้ในขั้นตอนตรวจข้อสอบ)">
      {error ? (
        <ErrorState message={error} onRetry={() => setTries((n) => n + 1)} />
      ) : !data ? (
        <LoadingState />
      ) : (
        <div className="space-y-4">
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-ink-muted">{DUTY_TH.owner}</dt>
              <dd className="font-medium">{owner?.full_name ?? "—"}</dd>
            </div>
            {(["proctor", "grader"] as const).map((duty) => (
              <div key={duty}>
                <dt className="text-ink-muted">{DUTY_TH[duty]}</dt>
                <dd className="mt-1 flex flex-wrap gap-2">
                  {dutyList(duty).length === 0 ? <span className="text-ink-muted">ยังไม่มี</span> : null}
                  {dutyList(duty).map((id) => (
                    <span key={id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-0.5 pl-3 pr-1 font-medium">
                      <span className="break-words">{names.get(id) ?? id}</span>
                      {data.can_edit ? (
                        <button
                          type="button"
                          aria-label={`ลบ ${names.get(id) ?? id} ออกจาก${DUTY_TH[duty]}`}
                          onClick={() => toggle(id, duty)}
                          className="flex size-7 items-center justify-center rounded-full text-ink-muted hover:bg-slate-200"
                        >
                          ×
                        </button>
                      ) : null}
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>

          {data.can_edit ? (
            <div className="space-y-3 border-t border-line pt-4">
              <TextField id="staff-search" label="ค้นหาครูเพื่อเพิ่ม" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
              {q.trim() && matches.length === 0 ? <p className="text-sm text-ink-muted">ไม่พบครูที่ค้นหา</p> : null}
              <ul className="space-y-2">
                {matches.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
                    <span className="min-w-0 break-words">{t.full_name}</span>
                    <span className="flex flex-wrap gap-2">
                      {(["proctor", "grader"] as const).map((duty) => {
                        const on = draft.has(`${t.id}|${duty}` as Pair);
                        return (
                          <Button key={duty} size="sm" variant={on ? "secondary" : "ghost"} aria-pressed={on} onClick={() => toggle(t.id, duty)}>
                            {on ? "✓ " : "+ "}
                            {DUTY_TH[duty]}
                          </Button>
                        );
                      })}
                    </span>
                  </li>
                ))}
              </ul>
              {saveError ? <Alert tone="error">{saveError}</Alert> : null}
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={save} busy={busy} busyLabel="กำลังบันทึก…" disabled={!dirty}>
                  บันทึกรายชื่อ
                </Button>
                {dirty ? <Badge tone="pending">มีการแก้ไขที่ยังไม่ได้บันทึก</Badge> : null}
              </div>
            </div>
          ) : (
            <p className="text-sm text-ink-muted">เฉพาะเจ้าของข้อสอบหรือฝ่ายวิชาการที่แก้ไขรายชื่อได้</p>
          )}
        </div>
      )}
    </Card>
  );
}
