"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { formatDateTime } from "@/lib/exams/labels";
import type { DeviceReadiness } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/layout";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { clock } from "@/components/teacher/monitor/time";
import { ReadinessTable } from "./readiness-table";
import { ReadinessTiles, type ReadinessFilter } from "./readiness-tiles";

export function ReadinessScreen({ examId }: { examId: string }) {
  const [data, setData] = useState<DeviceReadiness | null>(null);
  const [loadError, setLoadError] = useState<{ text: string; notFound: boolean } | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<ReadinessFilter>("all");
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setRefreshing(true);
    const r = await api<DeviceReadiness>(`/api/teacher/exams/${examId}/readiness`);
    inFlight.current = false;
    setRefreshing(false);
    if (r.ok) {
      setData(r.data);
      setUpdatedAt(Date.now());
      setRefreshError(false);
      setLoadError(null);
    } else {
      setRefreshError(true);
      setLoadError({ text: errorText(r.error), notFound: r.error.code === "NOT_FOUND" });
    }
  }, [examId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount
    void load();
    const t = setInterval(() => {
      if (!document.hidden) void load();
    }, 15000);
    const onVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  if (!data) {
    if (loadError) {
      return (
        <div className="space-y-4">
          <ErrorState message={loadError.notFound ? "ไม่พบข้อสอบนี้ หรือคุณไม่ได้เป็นผู้ดูแลการสอบ" : loadError.text} onRetry={loadError.notFound ? undefined : () => void load()} />
          <p className="text-center">
            <Link href="/teacher/exams" className="inline-flex min-h-11 items-center text-brand-700 hover:underline">← กลับไปรายการข้อสอบ</Link>
          </p>
        </div>
      );
    }
    return <LoadingState />;
  }

  const { exam, students, counts } = data;
  const pct = counts.assigned > 0 ? Math.round((counts.ready / counts.assigned) * 100) : 0;
  return (
    <div className="space-y-4">
      <p>
        <Link href={`/teacher/exams/${exam.id}/monitor`} className="inline-flex min-h-11 items-center text-brand-700 hover:underline">
          ← กลับไปหน้าควบคุมการสอบ
        </Link>
      </p>
      <PageHeader
        title={`ความพร้อมของอุปกรณ์: ${exam.title}`}
        description={`${formatDateTime(exam.opens_at)} – ${formatDateTime(exam.closes_at)}`}
        actions={
          <>
            <span className="self-center text-sm text-ink-muted" aria-live="off">
              อัปเดตล่าสุด {updatedAt ? clock(updatedAt) : "—"}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void load()} busy={refreshing} busyLabel="รีเฟรช">
              รีเฟรช
            </Button>
          </>
        }
      />
      <p className="text-sm text-ink-muted">
        ข้อมูลนี้มาจากการตรวจอุปกรณ์ที่นักเรียนทำเองในหน้า “ตรวจอุปกรณ์” หรือก่อนเข้าสอบ แสดงผลตรวจล่าสุดของแต่ละคน
      </p>
      {refreshError ? (
        <div className="rounded-lg border border-pending-200 bg-pending-50 px-4 py-3 text-sm text-pending-800" role="status">
          รีเฟรชข้อมูลไม่สำเร็จ ข้อมูลที่แสดงอาจไม่เป็นปัจจุบัน ระบบจะลองใหม่อัตโนมัติ
        </div>
      ) : null}

      {students.length === 0 ? (
        <EmptyState icon="users" title="ยังไม่มีนักเรียนที่มีสิทธิ์สอบ" description="ตรวจสอบว่าได้กำหนดห้องเรียนของข้อสอบนี้แล้ว และห้องมีนักเรียนอยู่" />
      ) : (
        <>
          <ReadinessTiles counts={counts} active={filter} onSelect={setFilter} />
          <p className="text-base font-medium text-ink">
            พร้อมแล้ว {counts.ready} จาก {counts.assigned} คน ({pct}%)
          </p>
          <ReadinessTable data={data} filter={filter} />
        </>
      )}
    </div>
  );
}
