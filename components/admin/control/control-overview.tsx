"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import type { ExamListItem, ExamMonitor } from "@/lib/exams/types";
import { PageHeader } from "@/components/ui/layout";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { ExamControlCard, type Phase } from "./exam-card";

const DAY = 86400_000;
const bangkokDay = (ms: number) => Math.floor((ms + 7 * 3600_000) / DAY);

function phaseOf(e: ExamListItem, now: number): Phase | null {
  if (!e.opens_at || !e.closes_at) return null;
  const opens = new Date(e.opens_at).getTime();
  const closes = new Date(e.closes_at).getTime();
  if (e.status === "approved") {
    if (opens <= now && now < closes) return "open";
    if (opens > now && opens - now <= DAY) return "upcoming";
    return null;
  }
  if (e.status === "closed" && (bangkokDay(closes) === bangkokDay(now) || bangkokDay(opens) === bangkokDay(now))) return "closed";
  return null;
}

type Row = { exam: ExamListItem; phase: Phase };

export function ControlOverview() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [counts, setCounts] = useState<Record<string, ExamMonitor["counts"]>>({});
  const [failed, setFailed] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const r = await api<{ items: ExamListItem[] }>("/api/teacher/exams");
    if (!r.ok) {
      inFlight.current = false;
      setError(errorText(r.error));
      return;
    }
    const now = Date.now();
    const list: Row[] = [];
    for (const exam of r.data.items) {
      const phase = phaseOf(exam, now);
      if (phase) list.push({ exam, phase });
    }
    const order = { open: 0, upcoming: 1, closed: 2 } as const;
    list.sort((a, b) => order[a.phase] - order[b.phase] || (a.exam.opens_at ?? "").localeCompare(b.exam.opens_at ?? ""));
    setError("");
    setRows(list);
    const results = await Promise.all(
      list
        .filter((x) => x.phase !== "upcoming")
        .map(async (x) => ({ id: x.exam.id, r: await api<ExamMonitor>(`/api/teacher/exams/${x.exam.id}/monitor`) })),
    );
    const next: Record<string, ExamMonitor["counts"]> = {};
    const bad = new Set<string>();
    for (const { id, r: res } of results) {
      if (res.ok) next[id] = res.data.counts;
      else bad.add(id);
    }
    setCounts((prev) => ({ ...prev, ...next }));
    setFailed(bad);
    inFlight.current = false;
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    void load();
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 10_000);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div>
      <PageHeader title="ควบคุมการสอบ" description="การสอบที่เปิดอยู่ ใกล้เปิดใน 24 ชั่วโมง และที่ปิดแล้ววันนี้ (อัปเดตทุก 10 วินาที)" />
      {rows === null ? (
        error ? <ErrorState message={error} onRetry={() => void load()} /> : <LoadingState />
      ) : (
        <div className="space-y-4">
          {error ? <p role="alert" className="rounded-lg border border-pending-200 bg-pending-50 px-4 py-3 text-sm text-pending-800">รีเฟรชข้อมูลไม่สำเร็จ ข้อมูลที่แสดงอาจไม่เป็นปัจจุบัน</p> : null}
          {rows.length === 0 ? (
            <EmptyState icon="shield" title="ไม่มีการสอบที่เปิดอยู่ในขณะนี้" description="การสอบที่ถึงเวลาเปิดจะแสดงที่นี่โดยอัตโนมัติ" />
          ) : (
            rows.map(({ exam, phase }) => (
              <ExamControlCard key={exam.id} exam={exam} phase={phase} counts={counts[exam.id]} failed={failed.has(exam.id)} />
            ))
          )}
        </div>
      )}
    </div>
  );
}
