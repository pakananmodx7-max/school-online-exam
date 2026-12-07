/**
 * Turns pasted exam text into structured questions for the teacher to review.
 * Pure and deterministic: no I/O, safe to run on the server or in tests.
 *
 * Nothing is dropped silently. Every line ends up in a question, or in
 * `unparsed` with its line number, and anything doubtful becomes an issue on
 * the question so that the preview can show it.
 *
 * Recognised layout (Thai or Latin labels, in any mix of the forms below):
 *
 *   1. คำถาม ... (2 คะแนน)          question: number + "." or ")"
 *   ก. ตัวเลือก                      choices: ก ข ค ง จ ฉ  or  A–F
 *   *ข. ตัวเลือกที่ถูก               answer: leading or trailing "*"
 *   ค. ...   ง. ...                  several choices on one line
 *   เฉลย: ข                          ... or an answer line
 *   คะแนน: 2                         points line
 *
 *   2. คำถามอัตนัย                   no choices -> essay
 *   แนวคำตอบ: ...
 *   เกณฑ์: ...
 */

export const IMAGE_MARK = "[รูปภาพที่นำเข้าไม่ได้]";
export const EQUATION_MARK = "[สมการที่นำเข้าไม่ได้]";
export const UNREADABLE_MARKS = [IMAGE_MARK, EQUATION_MARK] as const;

export type Issue = { level: "error" | "warning"; code: string; message: string };
export type ParsedOption = { label: string; body: string; is_correct: boolean };
export type ParsedQuestion = {
  number: number | null;
  line: number;
  type: "mcq" | "essay";
  stem: string;
  options: ParsedOption[];
  points: number;
  model_answer: string | null;
  rubric: string | null;
  issues: Issue[];
};
export type ParseResult = {
  questions: ParsedQuestion[];
  /** Text that could not be placed in any question. Shown to the teacher. */
  unparsed: { line: number; text: string }[];
  /** Question numbers missing from the sequence, e.g. 1, 2, 4 -> [3]. */
  missing_numbers: number[];
};

const THAI_LABELS = ["ก", "ข", "ค", "ง", "จ", "ฉ"];
const LATIN_LABELS = ["A", "B", "C", "D", "E", "F"];
const THAI_DIGITS = "๐๑๒๓๔๕๖๗๘๙";

const QUESTION_RE = /^(?:ข้อ(?:ที่)?\s*)?(\d{1,3})\s*[.)]\s+(.*)$|^(?:ข้อ(?:ที่)?\s*)?(\d{1,3})\s*[.)]$/;
const OPTION_RE = /^(\*\s*)?[(（]?([กขคงจฉA-Fa-f])[.)）]\s*(.*)$/;
const ANSWER_RE =
  /^(?:เฉลย|คำตอบที่ถูกต้อง|คำตอบที่ถูก|คำตอบ|ตอบ|answer|ans|key)\s*[:：.\-]?\s*(?:ข้อ\s*)?[(（]?([กขคงจฉA-Fa-f])[)）.]?$/i;
const POINTS_RE = /^[(（]?\s*(?:คะแนน|points?|score)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:คะแนน)?\s*[)）]?$/i;
const POINTS_ONLY_RE = /^[(（]\s*(\d+(?:\.\d+)?)\s*คะแนน\s*[)）]$/;
const STEM_POINTS_RE = /\s*[(（]\s*(\d+(?:\.\d+)?)\s*คะแนน\s*[)）]\s*$/;
const MODEL_RE = /^(?:แนวคำตอบ|แนวการตอบ|แนวตอบ|model answer)\s*[:：]\s*(.*)$/i;
const RUBRIC_RE = /^(?:เกณฑ์การให้คะแนน|เกณฑ์|rubric)\s*[:：]\s*(.*)$/i;
const TRAILING_MARK_RE = /\s*(?:\*|✓|✔|\(ถูก\)|\(เฉลย\))\s*$/;

type Draft = ParsedQuestion & {
  answerLabel: string | null;
  labels: string[] | null; // which alphabet this question's choices use
  target: "stem" | "option" | "model" | "rubric" | "meta";
};

function labelIndex(label: string): { set: string[]; index: number } | null {
  const thai = THAI_LABELS.indexOf(label);
  if (thai >= 0) return { set: THAI_LABELS, index: thai };
  const latin = LATIN_LABELS.indexOf(label.toUpperCase());
  if (latin >= 0) return { set: LATIN_LABELS, index: latin };
  return null;
}

function normalise(line: string): string {
  let out = line.replace(/[  -  　]/g, " ").replace(/[​-‍﻿]/g, "");
  // Thai digits at the start of a line ("๑.") count as a question number.
  out = out.replace(/^(\s*(?:ข้อ(?:ที่)?\s*)?)([๐-๙]{1,3})(?=\s*[.)])/, (_m, prefix: string, digits: string) =>
    prefix + [...digits].map((d) => THAI_DIGITS.indexOf(d)).join(""),
  );
  return out.replace(/\s+$/, "");
}

/** Splits "ก. หนึ่ง  ข. สอง ค. สาม" into separate choices, in label order only. */
function splitInlineOptions(first: { label: string; body: string }, set: string[], startIndex: number) {
  const parts = [first];
  let index = startIndex;
  for (;;) {
    const next = set[index + 1];
    if (!next) break;
    const current = parts[parts.length - 1];
    const pattern = new RegExp(`\\s+[(（]?${set === LATIN_LABELS ? `[${next}${next.toLowerCase()}]` : next}[.)）]\\s+`);
    const match = pattern.exec(current.body);
    if (!match) break;
    const rest = current.body.slice(match.index + match[0].length);
    current.body = current.body.slice(0, match.index);
    parts.push({ label: next, body: rest });
    index++;
  }
  return parts;
}

function takeMark(body: string): { body: string; marked: boolean } {
  let text = body.trim();
  let marked = false;
  if (text.startsWith("*")) {
    marked = true;
    text = text.slice(1).trim();
  }
  if (TRAILING_MARK_RE.test(text)) {
    marked = true;
    text = text.replace(TRAILING_MARK_RE, "").trim();
  }
  return { body: text, marked };
}

export function parseQuestions(input: string): ParseResult {
  const lines = input.replace(/\r\n?/g, "\n").split("\n");
  const drafts: Draft[] = [];
  const unparsed: ParseResult["unparsed"] = [];
  let current: Draft | null = null;

  const append = (existing: string, text: string, joiner: string) => (existing ? existing + joiner + text : text);

  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const line = normalise(raw).trim();
    if (!line) return;

    const question = QUESTION_RE.exec(line);
    if (question) {
      current = {
        number: Number(question[1] ?? question[3]),
        line: lineNo,
        type: "essay",
        stem: (question[2] ?? "").trim(),
        options: [],
        points: 1,
        model_answer: null,
        rubric: null,
        issues: [],
        answerLabel: null,
        labels: null,
        target: "stem",
      };
      drafts.push(current);
      return;
    }

    if (!current) {
      unparsed.push({ line: lineNo, text: line });
      return;
    }
    const q: Draft = current;

    const answer = ANSWER_RE.exec(line);
    if (answer) {
      q.answerLabel = answer[1];
      q.target = "meta";
      return;
    }
    const points = POINTS_RE.exec(line) ?? POINTS_ONLY_RE.exec(line);
    if (points) {
      q.points = Number(points[1]);
      q.target = "meta";
      return;
    }
    const model = MODEL_RE.exec(line);
    if (model) {
      q.model_answer = model[1].trim();
      q.target = "model";
      return;
    }
    const rubric = RUBRIC_RE.exec(line);
    if (rubric) {
      q.rubric = rubric[1].trim();
      q.target = "rubric";
      return;
    }

    const option = OPTION_RE.exec(line);
    if (option) {
      const info = labelIndex(option[2]);
      const sameSet = info && (!q.labels || q.labels === info.set);
      // Accept only labels that continue the sequence; anything else is ordinary text
      // (for example a sentence that happens to start with "A.").
      if (info && sameSet && info.index >= q.options.length && (q.options.length > 0 || info.index === 0)) {
        if (info.index > q.options.length) {
          q.issues.push({
            level: "error",
            code: "OPTION_GAP",
            message: `ไม่พบตัวเลือก ${info.set.slice(q.options.length, info.index).join(", ")} ก่อนตัวเลือก ${info.set[info.index]}`,
          });
          for (let k = q.options.length; k < info.index; k++) {
            q.options.push({ label: info.set[k], body: "", is_correct: false });
          }
        }
        q.labels = info.set;
        const pieces = splitInlineOptions({ label: info.set[info.index], body: (option[1] ? "*" : "") + option[3] }, info.set, info.index);
        for (const piece of pieces) {
          const { body, marked } = takeMark(piece.body);
          q.options.push({ label: piece.label, body, is_correct: marked });
        }
        q.target = "option";
        return;
      }
    }

    // Continuation of whatever came before.
    switch (q.target) {
      case "stem":
        q.stem = append(q.stem, line, "\n");
        break;
      case "option": {
        const last = q.options[q.options.length - 1];
        const { body, marked } = takeMark(line);
        last.body = append(last.body, body, " ");
        if (marked) last.is_correct = true;
        break;
      }
      case "model":
        q.model_answer = append(q.model_answer ?? "", line, "\n");
        break;
      case "rubric":
        q.rubric = append(q.rubric ?? "", line, "\n");
        break;
      default:
        unparsed.push({ line: lineNo, text: line });
    }
  });

  const seen = new Map<number, number>();
  const questions = drafts.map((draft): ParsedQuestion => {
    const { answerLabel, ...rest } = draft;
    const q: Omit<typeof rest, "labels" | "target"> & { labels?: unknown; target?: unknown } = rest;
    delete q.labels;
    delete q.target;
    const issues = q.issues;

    const stemPoints = STEM_POINTS_RE.exec(q.stem);
    if (stemPoints) {
      q.points = Number(stemPoints[1]);
      q.stem = q.stem.replace(STEM_POINTS_RE, "").trim();
    }

    q.type = q.options.length > 0 ? "mcq" : "essay";

    if (!q.stem) issues.push({ level: "error", code: "STEM_EMPTY", message: "ไม่พบข้อความคำถาม" });
    if (!(q.points > 0 && q.points <= 100)) {
      issues.push({ level: "error", code: "POINTS_INVALID", message: "คะแนนต้องมากกว่า 0 และไม่เกิน 100" });
    }

    if (q.type === "mcq") {
      if (answerLabel) {
        const info = labelIndex(answerLabel);
        const target = info ? q.options[info.index] : undefined;
        if (target && target.body) target.is_correct = true;
        else {
          issues.push({
            level: "error",
            code: "ANSWER_NOT_IN_OPTIONS",
            message: `เฉลยระบุตัวเลือก ${answerLabel} แต่ไม่พบตัวเลือกนี้ในข้อ`,
          });
        }
      }
      const correct = q.options.filter((o) => o.is_correct).length;
      if (q.options.length < 2) {
        issues.push({ level: "error", code: "OPTION_COUNT", message: "ข้อปรนัยต้องมีตัวเลือกอย่างน้อย 2 ตัวเลือก" });
      }
      if (q.options.length > 6) {
        issues.push({ level: "error", code: "OPTION_COUNT", message: "ข้อปรนัยมีตัวเลือกได้ไม่เกิน 6 ตัวเลือก" });
      }
      if (q.options.some((o) => !o.body)) {
        issues.push({ level: "error", code: "OPTION_EMPTY", message: "มีตัวเลือกที่ไม่มีข้อความ" });
      }
      if (correct === 0 && !issues.some((x) => x.code === "ANSWER_NOT_IN_OPTIONS")) {
        issues.push({ level: "error", code: "NO_ANSWER", message: "ยังไม่ได้ระบุเฉลย" });
      }
      if (correct > 1) {
        issues.push({ level: "error", code: "MULTIPLE_ANSWERS", message: "ระบุเฉลยมากกว่า 1 ตัวเลือก กรุณาเลือกเพียงตัวเลือกเดียว" });
      }
    } else {
      if (answerLabel) {
        issues.push({
          level: "error",
          code: "ANSWER_WITHOUT_OPTIONS",
          message: `มีเฉลย (${answerLabel}) แต่ไม่พบตัวเลือกของข้อนี้ ตัวเลือกอาจนำเข้าไม่ครบ`,
        });
      } else {
        issues.push({
          level: "warning",
          code: "ESSAY_ASSUMED",
          message: "ไม่พบตัวเลือก จึงจัดเป็นข้อสอบอัตนัย กรุณาตรวจสอบว่าถูกต้อง",
        });
      }
    }

    const text = [q.stem, ...q.options.map((o) => o.body), q.model_answer ?? "", q.rubric ?? ""].join("\n");
    if (text.includes(IMAGE_MARK)) {
      issues.push({
        level: "error",
        code: "IMAGE_NOT_IMPORTED",
        message: "ข้อนี้มีรูปภาพในไฟล์ต้นฉบับซึ่งนำเข้าไม่ได้ กรุณาแก้ไขข้อความแล้วลบเครื่องหมาย [รูปภาพที่นำเข้าไม่ได้] ออก",
      });
    }
    if (text.includes(EQUATION_MARK)) {
      issues.push({
        level: "error",
        code: "EQUATION_NOT_IMPORTED",
        message: "ข้อนี้มีสมการในไฟล์ต้นฉบับซึ่งนำเข้าไม่ได้ กรุณาพิมพ์สมการเป็นข้อความแล้วลบเครื่องหมาย [สมการที่นำเข้าไม่ได้] ออก",
      });
    }

    if (q.number !== null) {
      const first = seen.get(q.number);
      if (first !== undefined) {
        issues.push({
          level: "warning",
          code: "DUPLICATE_NUMBER",
          message: `เลขข้อ ${q.number} ซ้ำกับข้อที่บรรทัด ${first} อาจเป็นตัวเลือกที่ใช้ตัวเลขนำหน้า`,
        });
      } else seen.set(q.number, q.line);
    }
    return q;
  });

  const numbers = [...seen.keys()].sort((a, b) => a - b);
  const missing: number[] = [];
  if (numbers.length > 0) {
    for (let n = numbers[0]; n < numbers[numbers.length - 1]; n++) {
      if (!seen.has(n)) missing.push(n);
      if (missing.length >= 50) break;
    }
  }

  return { questions, unparsed, missing_numbers: missing };
}

/** True when the question could be saved as it stands. */
export function isReady(question: Pick<ParsedQuestion, "issues">): boolean {
  return !question.issues.some((i) => i.level === "error");
}
