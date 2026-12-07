"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { api, errorText } from "@/lib/client/api";
import { formatDateTime } from "@/lib/exams/labels";
import type { StudentExam, StudentExamList } from "@/lib/exams/types";

type Loaded = { key: number; items?: StudentExam[]; offset: number; now: number; error?: string };
type Phase = "upcoming" | "open" | "closed";

const dayKey = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

function phaseOf(e: StudentExam, now: number): Phase {
  if (now < new Date(e.opens_at).getTime()) return "upcoming";
  if (now >= new Date(e.closes_at).getTime()) return "closed";
  return "open";
}

function ExamCard({ exam, phase }: { exam: StudentExam; phase: Phase }) {
  return (
    <article className="rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 break-words text-sm font-medium text-brand-700">{exam.subject_name}</p>
        {phase === "open" ? <Badge tone="success">เปิดสอบอยู่</Badge> : phase === "upcoming" ? <Badge>ยังไม่ถึงเวลาสอบ</Badge> : <Badge>หมดเวลาแล้ว</Badge>}
      </div>
      <h3 className="mt-1 break-words text-xl font-semibold text-ink">{exam.title}</h3>
      <dl className="mt-3 space-y-1 text-base">
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-ink-muted">เวลาสอบ</dt>
          <dd>{formatDateTime(exam.opens_at)} – {formatDateTime(exam.closes_at)}</dd>
        </div>
        <div className="flex flex-wrap gap-x-2">
          <dt className="sr-only">เวลาทำข้อสอบ</dt>
          <dd>เวลาทำข้อสอบ {exam.duration_minutes} นาที · {exam.item_count} ข้อ</dd>
        </div>
      </dl>
      {phase === "upcoming" ? <p className="mt-3 text-base text-ink-muted">เปิดสอบ {formatDateTime(exam.opens_at)}</p> : null}
      {phase === "open" ? (
        <div className="mt-4">
          <Button size="lg" disabled className="w-full sm:w-auto">เข้าสอบ</Button>
          <p className="mt-2 text-sm text-ink-muted">ระบบเข้าสอบยังไม่เปิดใช้งาน</p>
        </div>
      ) : null}
    </article>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-3 text-lg font-semibold text-ink">{title}</h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}

export function ExamSchedule() {
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [clock, setClock] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<StudentExamList>("/api/student/exams");
      if (cancelled) return;
      // Offset between the server clock and this device, computed once per load.
      const offset = r.ok ? new Date(r.data.server_now).getTime() - Date.now() : 0;
      setLoaded(r.ok ? { key: reload, items: r.data.items, offset, now: Date.now() + offset } : { key: reload, offset, now: Date.now(), error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  // Re-evaluate the state chips every 30 s without refetching.
  useEffect(() => {
    if (!loaded) return;
    const offset = loaded.offset;
    const t = setInterval(() => setClock(Date.now() + offset), 30_000);
    return () => clearInterval(t);
  }, [loaded]);

  const loading = loaded?.key !== reload;
  const refresh = (
    <Button variant="secondary" icon="history" onClick={() => setReload((n) => n + 1)} busy={loading && loaded !== null}>
      รีเฟรช
    </Button>
  );

  let body: React.ReactNode;
  if (!loaded) body = <LoadingState />;
  else if (loaded.error && !loaded.items) body = <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} />;
  else if (!loaded.items || loaded.items.length === 0) body = <EmptyState icon="calendar" title="ยังไม่มีกำหนดสอบ" description="เมื่อครูกำหนดการสอบให้ห้องของคุณ รายการสอบจะแสดงที่นี่พร้อมวันและเวลา" />;
  else {
    const now = Math.max(clock ?? 0, loaded.now);
    const today = dayKey(now);
    const sorted = [...loaded.items].sort((a, b) => new Date(a.opens_at).getTime() - new Date(b.opens_at).getTime());
    const withPhase = sorted.map((e) => ({ e, phase: phaseOf(e, now) }));
    const todayList = withPhase.filter(({ e, phase }) => phase === "open" || (phase !== "closed" && dayKey(new Date(e.opens_at).getTime()) === today) || (phase === "closed" && dayKey(new Date(e.closes_at).getTime()) === today));
    const rest = withPhase.filter((x) => !todayList.includes(x));
    const upcoming = rest.filter((x) => x.phase === "upcoming");
    const past = rest.filter((x) => x.phase === "closed").reverse();
    body = (
      <div className="space-y-6">
        {todayList.length ? <Group title="วันนี้">{todayList.map(({ e, phase }) => <ExamCard key={e.id} exam={e} phase={phase} />)}</Group> : null}
        {upcoming.length ? <Group title="กำลังจะถึง">{upcoming.map(({ e, phase }) => <ExamCard key={e.id} exam={e} phase={phase} />)}</Group> : null}
        {past.length ? <Group title="ที่ผ่านมา">{past.map(({ e, phase }) => <ExamCard key={e.id} exam={e} phase={phase} />)}</Group> : null}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3 flex justify-end">{refresh}</div>
      {body}
    </div>
  );
}
