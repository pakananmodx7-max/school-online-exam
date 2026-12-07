"use client";

import { Button } from "@/components/ui/button";
import type { PaperItem } from "@/lib/exams/types";

const LETTERS = ["ก", "ข", "ค", "ง", "จ", "ฉ"];
export const ESSAY_MAX = 20000;

export type AnswerValue = { option_id: string | null; text: string | null };

export function QuestionView({
  item,
  index,
  total,
  answer,
  flagged,
  disabled,
  onChange,
  onToggleFlag,
}: {
  item: PaperItem;
  index: number;
  total: number;
  answer: AnswerValue | undefined;
  flagged: boolean;
  disabled: boolean;
  onChange: (value: AnswerValue, slow: boolean) => void;
  onToggleFlag: () => void;
}) {
  const selected = answer?.option_id ?? null;
  const text = answer?.text ?? "";
  const hasAnswer = item.type === "mcq" ? selected !== null : text.length > 0;

  return (
    <section aria-label="คำถาม" className="rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-lg font-semibold text-ink">
          ข้อ {index + 1} จาก {total}
        </h2>
        <p className="text-sm text-ink-muted">{item.points} คะแนน</p>
      </div>
      <p className="mt-4 whitespace-pre-wrap break-words text-lg leading-relaxed text-ink">{item.stem}</p>

      {item.type === "mcq" ? (
        <div role="radiogroup" aria-label="ตัวเลือกคำตอบ" className="mt-5 space-y-2">
          {item.options.map((o, i) => {
            const on = selected === o.id;
            return (
              <label
                key={o.id}
                className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border p-3 text-base focus-within:ring-2 focus-within:ring-brand-200 ${
                  on ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600" : "border-slate-300 bg-surface hover:bg-slate-50"
                } ${disabled ? "cursor-not-allowed opacity-70" : ""}`}
              >
                <input
                  type="radio"
                  name={`q-${item.id}`}
                  value={o.id}
                  checked={on}
                  disabled={disabled}
                  onChange={() => onChange({ option_id: o.id, text: null }, false)}
                  className="mt-1 size-5 shrink-0 accent-brand-700"
                />
                <span className="min-w-0 whitespace-pre-wrap break-words">
                  <span className="mr-1.5 font-semibold text-brand-800">{LETTERS[i] ?? i + 1}.</span>
                  {o.body}
                </span>
              </label>
            );
          })}
        </div>
      ) : (
        <div className="mt-5">
          <label htmlFor={`essay-${item.id}`} className="block text-sm font-medium text-ink">
            คำตอบของคุณ
          </label>
          <textarea
            id={`essay-${item.id}`}
            value={text}
            maxLength={ESSAY_MAX}
            disabled={disabled}
            rows={12}
            onChange={(e) => onChange({ option_id: null, text: e.target.value }, true)}
            className="mt-1 block min-h-64 w-full rounded-lg border border-slate-300 bg-surface p-3 text-base leading-relaxed focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-slate-100"
          />
          <p className="mt-1 text-right text-sm tabular-nums text-ink-muted">
            {text.length.toLocaleString("th-TH")} / {ESSAY_MAX.toLocaleString("th-TH")}
          </p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 text-sm font-medium text-ink hover:bg-slate-50 focus-within:ring-2 focus-within:ring-brand-200">
          <input type="checkbox" checked={flagged} onChange={onToggleFlag} className="size-5 accent-pending-700" />
          <span aria-hidden="true" className={flagged ? "text-pending-700" : "text-slate-400"}>⚑</span>
          ทำเครื่องหมายไว้กลับมาดู
        </label>
        {hasAnswer ? (
          <Button
            variant="secondary"
            size="sm"
            className="min-h-11"
            disabled={disabled}
            onClick={() => onChange({ option_id: null, text: item.type === "essay" ? "" : null }, false)}
          >
            ล้างคำตอบ
          </Button>
        ) : null}
      </div>
    </section>
  );
}
