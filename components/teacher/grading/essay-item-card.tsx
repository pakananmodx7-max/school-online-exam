"use client";

import { useState } from "react";
import { formatDateTime } from "@/lib/exams/labels";
import type { GradingAttemptItem } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { cardCls, hintCls, inputCls, labelCls } from "@/components/ui/styles";
import { fmt } from "./format";

export type Draft = { points: string; feedback: string };

/** Mirrors the server: 0..max with at most 2 decimals. Empty is allowed (draft comment). */
export function validatePoints(value: string, max: number): string {
  const v = value.trim();
  if (v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return "กรุณากรอกคะแนนเป็นตัวเลข";
  if (n < 0 || n > max) return `คะแนนต้องอยู่ระหว่าง 0 ถึง ${fmt(max)}`;
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) return "คะแนนมีทศนิยมได้ไม่เกิน 2 ตำแหน่ง";
  return "";
}

function Plain({ text }: { text: string }) {
  return <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{text}</p>;
}

export function EssayItemCard({
  item,
  draft,
  error,
  onChange,
}: {
  item: GradingAttemptItem;
  draft: Draft;
  error: string;
  onChange: (d: Draft) => void;
}) {
  const [open, setOpen] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  const n = item.position;
  const pid = `points-${item.item_id}`;
  const fid = `feedback-${item.item_id}`;
  return (
    <section className={`${cardCls} min-w-0 space-y-4`} aria-label={`ข้อ ${n}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-ink">ข้อ {n}</h3>
        <span className="text-sm tabular-nums text-ink-muted">คะแนนเต็ม {fmt(item.max_points)}</span>
      </div>
      <div className="text-ink">
        <Plain text={item.stem} />
      </div>

      <div className="rounded-lg border border-slate-300 bg-slate-50 p-3">
        <p className="mb-1 text-sm font-medium text-ink-muted">คำตอบของนักเรียน</p>
        {item.answered ? (
          <div className="max-h-[32rem] overflow-y-auto">
            <Plain text={item.answer ?? ""} />
          </div>
        ) : (
          <p className="text-pending-800">นักเรียนไม่ได้ตอบข้อนี้ (ได้ 0 คะแนนโดยอัตโนมัติ)</p>
        )}
      </div>

      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="rounded-lg border border-line px-3 py-2">
        <summary className="min-h-9 cursor-pointer py-1 text-sm font-medium text-brand-700">ดูแนวคำตอบและเกณฑ์การให้คะแนน</summary>
        <div className="mt-2 space-y-3 text-sm">
          {item.model_answer ? (
            <div>
              <p className="font-medium text-ink-muted">แนวคำตอบ</p>
              <Plain text={item.model_answer} />
            </div>
          ) : null}
          {item.rubric ? (
            <div>
              <p className="font-medium text-ink-muted">เกณฑ์การให้คะแนน (Rubric)</p>
              <Plain text={item.rubric} />
            </div>
          ) : null}
          {!item.model_answer && !item.rubric ? <p className="text-ink-muted">ไม่ได้กำหนดเกณฑ์ไว้</p> : null}
        </div>
      </details>

      {item.answered ? (
        <div className="space-y-3">
          <div>
            <TextField
              id={pid}
              label={`คะแนนข้อ ${n}`}
              type="number"
              inputMode="decimal"
              min={0}
              max={item.max_points}
              step={0.25}
              value={draft.points}
              error={error}
              hint={`0 – ${fmt(item.max_points)}`}
              className="max-w-xs"
              onChange={(e) => onChange({ ...draft, points: e.target.value })}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => onChange({ ...draft, points: "0" })}>
                0
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onChange({ ...draft, points: fmt(item.max_points / 2) })}>
                ครึ่ง
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onChange({ ...draft, points: fmt(item.max_points) })}>
                เต็ม
              </Button>
            </div>
          </div>
          <div>
            <label htmlFor={fid} className={labelCls}>
              ความคิดเห็นถึงนักเรียน ข้อ {n}
            </label>
            <textarea
              id={fid}
              rows={3}
              maxLength={2000}
              value={draft.feedback}
              onChange={(e) => onChange({ ...draft, feedback: e.target.value })}
              className={`${inputCls} py-2`}
              aria-describedby={`${fid}-count`}
            />
            <p id={`${fid}-count`} className={`${hintCls} tabular-nums`}>
              {draft.feedback.length}/2000
            </p>
          </div>
          {item.graded_at ? (
            <p className="text-sm text-ink-muted">
              ตรวจล่าสุดโดย {item.graded_by_name ?? "—"} เมื่อ {formatDateTime(item.graded_at)}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
