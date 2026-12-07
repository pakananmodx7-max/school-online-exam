import { UNREADABLE_MARKS } from "@/lib/questions/parse";
import type { Question, QuestionInput, QuestionType } from "@/lib/exams/types";

/** Letters shown next to choices, by position. */
export const OPTION_LABELS = ["ก", "ข", "ค", "ง", "จ", "ฉ"] as const;
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;

export type DraftOption = { body: string; is_correct: boolean };
/** What the teacher is typing. Numbers stay as text until validated. */
export type Draft = {
  type: QuestionType;
  stem: string;
  points: string;
  options: DraftOption[];
  model_answer: string;
  rubric: string;
};

export type DraftErrors = {
  stem?: string;
  points?: string;
  options?: string;
  optionBodies: (string | undefined)[];
  model_answer?: string;
  rubric?: string;
};

export function blankOptions(): DraftOption[] {
  return [
    { body: "", is_correct: false },
    { body: "", is_correct: false },
  ];
}

export function blankDraft(): Draft {
  return { type: "mcq", stem: "", points: "1", options: blankOptions(), model_answer: "", rubric: "" };
}

export function draftFromQuestion(q: Question): Draft {
  return {
    type: q.type,
    stem: q.stem,
    points: String(q.points),
    options: q.options.map((o) => ({ body: o.body, is_correct: o.is_correct })),
    model_answer: q.model_answer ?? "",
    rubric: q.rubric ?? "",
  };
}

const hasMark = (value: string) => UNREADABLE_MARKS.some((mark) => value.includes(mark));
const markMessage = "มีเครื่องหมายของรูปภาพหรือสมการที่นำเข้าไม่ได้ กรุณาแก้ไขข้อความแล้วลบเครื่องหมายนั้นออก";

/** Same rules as `questionSchema` on the server, with Thai messages. */
export function validateDraft(d: Draft): DraftErrors {
  const errors: DraftErrors = { optionBodies: [] };
  const stem = d.stem.trim();
  if (!stem) errors.stem = "ยังไม่ได้กรอกโจทย์";
  else if (stem.length > 10000) errors.stem = "โจทย์ยาวเกิน 10,000 ตัวอักษร";
  else if (hasMark(stem)) errors.stem = markMessage;

  const points = Number(d.points);
  if (d.points.trim() === "" || !Number.isFinite(points) || points <= 0 || points > 100) {
    errors.points = "คะแนนต้องมากกว่า 0 และไม่เกิน 100";
  }

  if (d.type === "mcq") {
    if (d.options.length < MIN_OPTIONS || d.options.length > MAX_OPTIONS) {
      errors.options = "ข้อสอบปรนัยต้องมีตัวเลือก 2–6 ข้อ";
    } else if (d.options.filter((o) => o.is_correct).length !== 1) {
      errors.options = "ต้องเลือกเฉลยที่ถูกต้อง 1 ข้อ";
    }
    errors.optionBodies = d.options.map((o) => {
      const body = o.body.trim();
      if (!body) return "ยังไม่ได้กรอกตัวเลือก";
      if (body.length > 2000) return "ตัวเลือกยาวเกิน 2,000 ตัวอักษร";
      if (hasMark(body)) return markMessage;
      return undefined;
    });
  } else {
    if (d.model_answer.trim().length > 10000) errors.model_answer = "ยาวเกิน 10,000 ตัวอักษร";
    else if (hasMark(d.model_answer)) errors.model_answer = markMessage;
    if (d.rubric.trim().length > 10000) errors.rubric = "ยาวเกิน 10,000 ตัวอักษร";
    else if (hasMark(d.rubric)) errors.rubric = markMessage;
  }
  return errors;
}

export function errorList(e: DraftErrors): string[] {
  return [e.stem, e.points, e.options, ...e.optionBodies, e.model_answer, e.rubric].filter((x): x is string => !!x);
}

export const hasErrors = (e: DraftErrors) => errorList(e).length > 0;

export function toInput(d: Draft): QuestionInput {
  const mcq = d.type === "mcq";
  return {
    type: d.type,
    stem: d.stem.trim(),
    points: Number(d.points),
    options: mcq ? d.options.map((o) => ({ body: o.body.trim(), is_correct: o.is_correct })) : [],
    model_answer: mcq ? null : d.model_answer.trim() || null,
    rubric: mcq ? null : d.rubric.trim() || null,
  };
}

/** Letter of the correct choice by position, or null. */
export function correctLetter(options: { is_correct: boolean }[]): string | null {
  const i = options.findIndex((o) => o.is_correct);
  return i >= 0 ? (OPTION_LABELS[i] ?? String(i + 1)) : null;
}
