"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { hintCls, inputCls, labelCls } from "@/components/ui/styles";
import {
  MAX_OPTIONS,
  MIN_OPTIONS,
  OPTION_LABELS,
  type Draft,
  type DraftErrors,
} from "./draft";

export function TextAreaField({
  id,
  label,
  value,
  onChange,
  rows = 3,
  disabled,
  error,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  disabled?: boolean;
  error?: string;
  hint?: ReactNode;
}) {
  const describedBy = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={id} className={labelCls}>
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        className={`${inputCls} py-2 ${error ? "border-danger-600" : ""}`}
      />
      {hint && !error ? (
        <p id={`${id}-hint`} className={hintCls}>
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-sm text-danger-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * The fields every question has: type, stem, points, and either choices
 * (with one answer) or a model answer and rubric. Used by the editor and by
 * each card of the import preview.
 */
export function QuestionFields({
  idPrefix,
  draft,
  errors,
  disabled,
  onChange,
}: {
  idPrefix: string;
  draft: Draft;
  /** Pass undefined to hide error text (e.g. before the first save attempt). */
  errors?: DraftErrors;
  disabled?: boolean;
  onChange: (next: Draft) => void;
}) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const mcq = draft.type === "mcq";
  const options = draft.options;

  function setType(type: Draft["type"]) {
    if (type === "mcq" && draft.options.length < MIN_OPTIONS) {
      const filled = [...draft.options];
      while (filled.length < MIN_OPTIONS) filled.push({ body: "", is_correct: false });
      set({ type, options: filled });
    } else set({ type });
  }

  function setOption(i: number, patch: Partial<Draft["options"][number]>) {
    set({ options: options.map((o, k) => (k === i ? { ...o, ...patch } : o)) });
  }

  function chooseAnswer(i: number) {
    set({ options: options.map((o, k) => ({ ...o, is_correct: k === i })) });
  }

  function removeOption(i: number) {
    set({ options: options.filter((_, k) => k !== i) });
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          id={`${idPrefix}-type`}
          label="ประเภท"
          value={draft.type}
          disabled={disabled}
          onChange={(e) => setType(e.target.value as Draft["type"])}
        >
          <option value="mcq">ปรนัย (เลือกตอบ)</option>
          <option value="essay">อัตนัย (เขียนตอบ)</option>
        </SelectField>
        <TextField
          id={`${idPrefix}-points`}
          label="คะแนน"
          type="number"
          inputMode="decimal"
          min={0}
          max={100}
          step="any"
          value={draft.points}
          disabled={disabled}
          onChange={(e) => set({ points: e.target.value })}
          error={errors?.points}
        />
      </div>

      <TextAreaField
        id={`${idPrefix}-stem`}
        label="โจทย์"
        rows={4}
        value={draft.stem}
        disabled={disabled}
        onChange={(v) => set({ stem: v })}
        error={errors?.stem}
      />

      {mcq ? (
        <fieldset className="min-w-0 space-y-2">
          <legend className={labelCls}>ตัวเลือก (เลือกวงกลม “เฉลย” ที่ตัวเลือกที่ถูกต้อง)</legend>
          {options.map((o, i) => {
            const letter = OPTION_LABELS[i] ?? String(i + 1);
            const bodyError = errors?.optionBodies[i];
            return (
              <div key={i} className="flex flex-wrap items-start gap-2 rounded-lg border border-line p-2 sm:flex-nowrap">
                <span aria-hidden="true" className="mt-2.5 w-6 shrink-0 text-center font-semibold text-ink-muted">
                  {letter}.
                </span>
                <div className="min-w-0 flex-1 basis-48">
                  <textarea
                    aria-label={`ตัวเลือก ${letter}`}
                    rows={2}
                    value={o.body}
                    disabled={disabled}
                    onChange={(e) => setOption(i, { body: e.target.value })}
                    aria-invalid={bodyError ? true : undefined}
                    className={`${inputCls} mt-0 py-2 ${bodyError ? "border-danger-600" : ""}`}
                  />
                  {bodyError ? <p className="mt-1 text-sm text-danger-700">{bodyError}</p> : null}
                </div>
                <label
                  className={`flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-2 text-sm ${
                    o.is_correct ? "bg-success-50 font-medium text-success-800" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name={`${idPrefix}-answer`}
                    checked={o.is_correct}
                    disabled={disabled}
                    onChange={() => chooseAnswer(i)}
                    aria-label={`เฉลย ตัวเลือก ${letter}`}
                    className="size-5 accent-success-700"
                  />
                  เฉลย
                </label>
                {!disabled ? (
                  <Button
                    variant="dangerOutline"
                    size="sm"
                    className="mt-1"
                    aria-label={`ลบตัวเลือก ${letter}`}
                    disabled={options.length <= MIN_OPTIONS}
                    onClick={() => removeOption(i)}
                  >
                    ลบ
                  </Button>
                ) : null}
              </div>
            );
          })}
          {errors?.options ? (
            <p role="alert" className="text-sm text-danger-700">
              {errors.options}
            </p>
          ) : null}
          {!disabled ? (
            <Button
              variant="secondary"
              size="sm"
              icon="plus"
              disabled={options.length >= MAX_OPTIONS}
              onClick={() => set({ options: [...options, { body: "", is_correct: false }] })}
            >
              เพิ่มตัวเลือก
            </Button>
          ) : null}
        </fieldset>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextAreaField
            id={`${idPrefix}-model`}
            label="แนวคำตอบ (ไม่บังคับ)"
            rows={4}
            value={draft.model_answer}
            disabled={disabled}
            onChange={(v) => set({ model_answer: v })}
            error={errors?.model_answer}
          />
          <TextAreaField
            id={`${idPrefix}-rubric`}
            label="เกณฑ์การให้คะแนน (ไม่บังคับ)"
            rows={4}
            value={draft.rubric}
            disabled={disabled}
            onChange={(v) => set({ rubric: v })}
            error={errors?.rubric}
          />
        </div>
      )}
    </div>
  );
}
