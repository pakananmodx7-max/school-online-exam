"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { ATTEMPT_STATUS, EVENT_TH, SUBMIT_REASON_TH } from "@/lib/exams/labels";
import type { AttemptEvents, MonitorStudent } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Modal } from "./modal";
import { dateTimeSeconds } from "./time";

type State = { loading: true } | { loading: false; data?: AttemptEvents; error?: string };

function extra(type: string, detail: Record<string, unknown>): string | null {
  const parts: string[] = [];
  if (type === "time_extended" && typeof detail.minutes === "number") parts.push(`เพิ่ม ${detail.minutes} นาที`);
  if (["time_extended", "reinstated", "cancelled"].includes(type) && typeof detail.reason === "string" && detail.reason) {
    parts.push(`เหตุผล: ${detail.reason}`);
  }
  return parts.length ? parts.join(" · ") : null;
}

export function HistoryDialog({ student, onClose }: { student: MonitorStudent; onClose: () => void }) {
  const [state, setState] = useState<State>({ loading: true });
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let alive = true;
    api<AttemptEvents>(`/api/teacher/attempts/${student.attempt_id}/events`).then((r) => {
      if (!alive) return;
      setState(r.ok ? { loading: false, data: r.data } : { loading: false, error: errorText(r.error) });
    });
    return () => {
      alive = false;
    };
  }, [student.attempt_id, tries]);

  const a = state.loading ? undefined : state.data?.attempt;
  const st = ATTEMPT_STATUS[a?.status ?? student.status];
  return (
    <Modal title={`ประวัติเหตุการณ์ ${student.full_name}`} onClose={onClose} wide>
      <p className="mb-3 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
        <span>{student.student_code}</span>
        {st ? <Badge tone={st.tone}>{st.label}</Badge> : null}
        {a?.submit_reason ? <span>{SUBMIT_REASON_TH[a.submit_reason] ?? a.submit_reason}</span> : null}
      </p>
      {state.loading ? (
        <LoadingState />
      ) : state.error || !state.data ? (
        <ErrorState message={state.error ?? "โหลดประวัติไม่ได้"} onRetry={() => { setState({ loading: true }); setTries((n) => n + 1); }} />
      ) : state.data.events.length === 0 ? (
        <EmptyState icon="history" title="ยังไม่มีเหตุการณ์ที่บันทึกไว้" />
      ) : (
        <ol className="max-h-[55dvh] space-y-3 overflow-y-auto border-l-2 border-line pl-4">
          {state.data.events.map((ev) => {
            const more = extra(ev.type, ev.detail ?? {});
            return (
              <li key={ev.id} className="min-w-0">
                <p className="text-xs tabular-nums text-ink-muted">{dateTimeSeconds(ev.created_at)}</p>
                <p className="break-words font-medium">{EVENT_TH[ev.type] ?? ev.type}</p>
                {more ? <p className="whitespace-pre-wrap break-words text-sm text-ink-muted">{more}</p> : null}
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-3 text-xs text-ink-muted">เหตุการณ์เป็นบันทึกสิ่งที่ระบบตรวจพบ ไม่ใช่ข้อสรุปว่านักเรียนทำผิด</p>
    </Modal>
  );
}
