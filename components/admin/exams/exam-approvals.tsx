"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/layout";
import { ErrorState, LoadingState } from "@/components/ui/states";
import { api, errorText } from "@/lib/client/api";
import type { ExamListItem } from "@/lib/exams/types";
import { AllPanel } from "./all-panel";
import { PendingPanel } from "./pending-panel";
import { SchedulePanel } from "./schedule-panel";

type Tab = "pending" | "schedule" | "all";
type Loaded = { key: number; items?: ExamListItem[]; error?: string; now: number };

const ts = (iso: string | null) => (iso ? new Date(iso).getTime() : Number.MAX_SAFE_INTEGER);

export function ExamApprovals() {
  const [tab, setTab] = useState<Tab>("pending");
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<{ items: ExamListItem[] }>("/api/teacher/exams");
      if (cancelled) return;
      setLoaded(r.ok ? { key: reload, items: r.data.items, now: Date.now() } : { key: reload, error: errorText(r.error), now: Date.now() });
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const loading = loaded?.key !== reload;
  const items = loaded?.items;
  const pending = (items ?? []).filter((e) => e.status === "pending_approval").sort((a, b) => ts(a.submitted_at) - ts(b.submitted_at));
  const approved = (items ?? []).filter((e) => e.status === "approved").sort((a, b) => ts(a.opens_at) - ts(b.opens_at));
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "pending", label: "รออนุมัติ", count: pending.length },
    { id: "schedule", label: "ตารางสอบ", count: approved.length },
    { id: "all", label: "ทั้งหมด", count: items?.length ?? 0 },
  ];

  function onKey(e: React.KeyboardEvent, index: number) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const next = tabs[(index + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    setTab(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }

  return (
    <div>
      <PageHeader
        title="อนุมัติและตารางสอบ"
        description="ตรวจข้อสอบที่ครูส่งมา และดูตารางสอบที่อนุมัติแล้ว"
        actions={
          <Button variant="secondary" icon="history" onClick={() => setReload((n) => n + 1)} busy={loading && loaded !== null}>
            รีเฟรช
          </Button>
        }
      />
      <div role="tablist" aria-label="หมวดข้อสอบ" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
        {tabs.map((t, i) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            role="tab"
            type="button"
            aria-selected={tab === t.id}
            aria-controls="exam-tabpanel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`-mb-px inline-flex min-h-11 items-center gap-2 whitespace-nowrap border-b-2 px-4 text-base font-medium ${
              tab === t.id ? "border-brand-700 text-brand-800" : "border-transparent text-ink-muted hover:text-ink"
            }`}
          >
            {t.label}
            {items ? (
              <span className={`rounded-full px-2 text-xs tabular-nums ${t.id === "pending" && t.count > 0 ? "bg-pending-50 text-pending-800" : "bg-slate-100 text-slate-700"}`}>{t.count}</span>
            ) : null}
          </button>
        ))}
      </div>
      <div id="exam-tabpanel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {loading && !items ? (
          <LoadingState />
        ) : loaded?.error && !items ? (
          <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} />
        ) : items ? (
          tab === "pending" ? <PendingPanel items={pending} /> : tab === "schedule" ? <SchedulePanel items={approved} now={loaded?.now ?? 0} /> : <AllPanel items={items} />
        ) : null}
      </div>
    </div>
  );
}
