"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Alert, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Card, PageHeader } from "@/components/ui/layout";
import { api, errorText } from "@/lib/client/api";
import { formatDateTime } from "@/lib/exams/labels";
import type { MyResult } from "@/lib/exams/types";
import { formatScore } from "./format";
import { ItemTable } from "./item-table";

type Loaded = { key: number; result?: MyResult; error?: string };

export function ResultView({ examId }: { examId: string }) {
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<MyResult>(`/api/student/exams/${examId}/result`);
      if (cancelled) return;
      setLoaded(
        r.ok
          ? { key: reload, result: r.data }
          : { key: reload, error: r.error.code === "NOT_FOUND" ? "ไม่พบผลสอบของการสอบนี้" : errorText(r.error) },
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [examId, reload]);

  const retry = () => setReload((n) => n + 1);
  const result = loaded?.key === reload ? loaded.result : undefined;
  let body: React.ReactNode;

  if (!loaded || loaded.key !== reload) body = <LoadingState />;
  else if (!result) body = <ErrorState message={loaded.error ?? "เกิดข้อผิดพลาด"} onRetry={retry} />;
  else if (!result.available) {
    if (result.why === "NOT_RELEASED") {
      body = (
        <EmptyState
          icon="clipboard"
          title="ยังไม่ประกาศผล"
          description={result.release_at ? `ครูกำหนดประกาศผลวันที่ ${formatDateTime(result.release_at)}` : "ครูจะประกาศผลภายหลัง"}
        />
      );
    } else {
      body = (
        <EmptyState
          icon="inbox"
          title={result.attempt_status === "cancelled" ? "การสอบนี้ถูกยกเลิก" : "ยังไม่มีผลสอบ เพราะยังไม่ได้ส่งข้อสอบ"}
        />
      );
    }
  } else {
    body = (
      <div className="space-y-5">
        <Card>
          <div className="flex flex-col items-start gap-3">
            <div data-testid="result-score" className="break-words text-4xl font-semibold tabular-nums text-ink sm:text-5xl">
              {formatScore(result.score)} / {formatScore(result.total_points)}
            </div>
            <div data-testid="result-kind" className="flex flex-wrap items-center gap-2">
              <Badge tone={result.is_final ? "success" : "pending"}>
                {result.is_final ? "คะแนนสุดท้าย" : "คะแนนชั่วคราว"}
              </Badge>
            </div>
            {!result.is_final ? (
              <Alert tone="pending">
                ยังไม่ใช่คะแนนสุดท้าย เพราะข้อสอบอัตนัยยังตรวจไม่ครบ (รอตรวจอีก {result.essay_pending} ข้อ) คะแนนที่เห็นเป็นคะแนนข้อสอบปรนัยเท่านั้น
              </Alert>
            ) : null}
          </div>
          <dl className="mt-5 divide-y divide-line border-t border-line">
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3">
              <dt className="text-ink-muted">คะแนนปรนัย (ตรวจอัตโนมัติ)</dt>
              <dd className="font-medium tabular-nums">{formatScore(result.auto_score)}</dd>
            </div>
            <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-3">
              <dt className="text-ink-muted">คะแนนอัตนัย (ครูตรวจ)</dt>
              <dd className="font-medium tabular-nums">{result.essay_score === null ? "รอตรวจ" : formatScore(result.essay_score)}</dd>
            </div>
          </dl>
        </Card>
        {result.visibility === "per_item" && result.items ? (
          <section aria-label="คะแนนรายข้อ">
            <h2 className="mb-3 text-lg font-semibold text-ink">คะแนนรายข้อ</h2>
            <ItemTable items={result.items} />
          </section>
        ) : null}
        <p className="text-sm text-ink-muted">ระบบไม่แสดงเฉลยของข้อสอบ</p>
      </div>
    );
  }

  return (
    <>
      <PageHeader title="ผลสอบ" description={result ? `${result.exam.subject_name} ${result.exam.title}` : undefined} />
      <Link href="/student" className="mb-4 inline-block text-brand-700 underline underline-offset-2">
        ← กลับหน้าตารางสอบ
      </Link>
      {body}
    </>
  );
}
