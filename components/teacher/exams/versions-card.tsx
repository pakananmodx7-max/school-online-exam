"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { formatDateTime } from "@/lib/exams/labels";
import type { ExamVersionDetail, ExamVersionSummary } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/layout";
import { Alert, ErrorState, LoadingState } from "@/components/ui/states";
import { AnswerKeyList } from "./answer-key";
import { versionKeyItems } from "./key-items";
import { Modal } from "./modal";
import { VersionStatusBadge } from "./status-badge";

export function VersionsCard({ examId, versions }: { examId: string; versions: ExamVersionSummary[] }) {
  const [viewing, setViewing] = useState<ExamVersionSummary | null>(null);
  return (
    <Card title="ประวัติการส่ง (เวอร์ชัน)">
      {versions.length === 0 ? (
        <p className="text-sm text-ink-muted">ยังไม่เคยส่งขออนุมัติ</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {versions.map((v) => (
            <li key={v.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">เวอร์ชัน {v.version_no}</span>
                  <VersionStatusBadge status={v.status} />
                  <span className="text-sm text-ink-muted">
                    {v.item_count} ข้อ · {v.total_points} คะแนน
                  </span>
                </div>
                <p className="text-sm text-ink-muted">
                  ส่งเมื่อ {formatDateTime(v.submitted_at)}
                  {v.reviewed_at ? ` · พิจารณาเมื่อ ${formatDateTime(v.reviewed_at)}` : ""}
                </p>
                {v.review_note ? <p className="whitespace-pre-wrap break-words text-sm">หมายเหตุ: {v.review_note}</p> : null}
              </div>
              <Button variant="secondary" size="sm" onClick={() => setViewing(v)}>
                ดูฉบับนี้
              </Button>
            </li>
          ))}
        </ul>
      )}
      {viewing ? <VersionDialog examId={examId} version={viewing} onClose={() => setViewing(null)} /> : null}
    </Card>
  );
}

type Loaded = { key: number; data?: ExamVersionDetail; error?: string };

function VersionDialog({ examId, version, onClose }: { examId: string; version: ExamVersionSummary; onClose: () => void }) {
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<ExamVersionDetail>(`/api/teacher/exams/${examId}/versions/${version.id}`);
      if (cancelled) return;
      setLoaded(r.ok ? { key: reload, data: r.data } : { key: reload, error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [examId, version.id, reload]);

  const loading = loaded?.key !== reload;
  return (
    <Modal title={`เวอร์ชัน ${version.version_no} (ฉบับที่ส่งแล้ว)`} onClose={onClose}>
      {loading ? <LoadingState /> : null}
      {!loading && loaded?.error ? <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} /> : null}
      {!loading && loaded?.data ? (
        <div className="space-y-3">
          <Alert tone="info">นี่คือข้อสอบฉบับที่ถูกส่งไว้ตอนนั้น แก้ไขไม่ได้ · {loaded.data.item_count} ข้อ · {loaded.data.total_points} คะแนน</Alert>
          <AnswerKeyList items={versionKeyItems(loaded.data)} />
        </div>
      ) : null}
    </Modal>
  );
}
