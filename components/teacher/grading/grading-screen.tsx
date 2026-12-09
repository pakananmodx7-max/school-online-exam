"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import type { GradingOverview, GradingState, GradingStudent } from "@/lib/exams/types";
import { Button, LinkButton } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/layout";
import { Alert, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { needsGrading } from "./format";
import { GradingPanel } from "./grading-panel";
import { GradingTable } from "./grading-table";
import { ProgressTiles } from "./progress-tiles";
import { PublicationCard } from "./publication-card";

export function GradingScreen({ examId }: { examId: string }) {
  const [overview, setOverview] = useState<GradingOverview | null>(null);
  const [loadError, setLoadError] = useState<{ text: string; notFound: boolean } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<GradingState | "all">("all");
  const [openId, setOpenId] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async (): Promise<GradingOverview | null> => {
    const mine = ++seq.current;
    setRefreshing(true);
    const r = await api<GradingOverview>(`/api/teacher/exams/${examId}/grading`);
    if (mine === seq.current) setRefreshing(false);
    if (r.ok) {
      setOverview(r.data);
      setLoadError(null);
      return r.data;
    }
    setLoadError({ text: errorText(r.error), notFound: r.error.code === "NOT_FOUND" || r.error.code === "FORBIDDEN" });
    return null;
  }, [examId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    void load();
  }, [load]);

  if (!overview) {
    if (loadError) {
      return (
        <div className="space-y-4">
          <ErrorState message={loadError.notFound ? "ไม่พบข้อสอบนี้ หรือคุณไม่ได้เป็นผู้ดูแลข้อสอบนี้" : loadError.text} onRetry={loadError.notFound ? undefined : () => void load()} />
          <p className="text-center">
            <Link href="/teacher/exams" className="inline-flex min-h-11 items-center text-brand-700 hover:underline">← กลับไปรายการข้อสอบ</Link>
          </p>
        </div>
      );
    }
    return <LoadingState />;
  }

  const { exam, students, essay_items } = overview;
  const open: GradingStudent | undefined = openId ? students.find((s) => s.student_id === openId) : undefined;
  const queue = open ? students.filter((s) => needsGrading(s.grading) || s.student_id === open.student_id) : [];

  return (
    <div className="space-y-4">
      <p>
        <Link href={`/teacher/exams/${exam.id}/monitor`} className="inline-flex min-h-11 items-center text-brand-700 hover:underline">
          ← กลับไปหน้าควบคุมการสอบ
        </Link>
      </p>
      <PageHeader
        title={`ตรวจข้อสอบ: ${exam.title}`}
        actions={
          <>
            <LinkButton href={`/teacher/reports/exams/${exam.id}`} variant="secondary" size="sm">
              รายงานคะแนน
            </LinkButton>
            <Button variant="secondary" size="sm" onClick={() => void load()} busy={refreshing} busyLabel="รีเฟรช">
              รีเฟรช
            </Button>
          </>
        }
      />
      {loadError ? (
        <div className="rounded-lg border border-pending-200 bg-pending-50 px-4 py-3 text-sm text-pending-800" role="status">
          รีเฟรชข้อมูลไม่สำเร็จ ข้อมูลที่แสดงอาจไม่เป็นปัจจุบัน
        </div>
      ) : null}

      {open && open.attempt_id && exam.can_grade ? (
        <GradingPanel
          key={open.attempt_id}
          student={open}
          queue={queue}
          onClose={() => setOpenId(null)}
          onSaved={load}
          onOpenNext={(s) => setOpenId(s.student_id)}
        />
      ) : (
        <>
          {!exam.can_grade ? <Alert tone="info">คุณดูสถานะการตรวจได้ แต่ไม่ได้รับมอบหมายให้เป็นผู้ตรวจข้อสอบนี้</Alert> : null}
          {essay_items.length === 0 ? <Alert tone="info">ข้อสอบนี้ไม่มีข้ออัตนัย คะแนนทั้งหมดตรวจอัตโนมัติแล้ว</Alert> : null}
          {students.length === 0 ? (
            <EmptyState icon="users" title="ยังไม่มีนักเรียนที่มีสิทธิ์สอบ" description="ตรวจสอบว่าได้กำหนดห้องเรียนของข้อสอบนี้แล้ว" />
          ) : (
            <>
              <ProgressTiles students={students} active={filter} onSelect={setFilter} />
              <GradingTable students={students} filter={filter} totalPoints={exam.total_points} canGrade={exam.can_grade} onOpen={(s) => setOpenId(s.student_id)} />
            </>
          )}
          <PublicationCard overview={overview} onDone={() => void load()} />
        </>
      )}
    </div>
  );
}
