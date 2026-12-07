import type { ParseIssue, ParsedQuestion } from "@/lib/exams/types";
import { errorList, validateDraft, type Draft } from "./draft";

/** One question of the preview, as the teacher is editing it. */
export type ImportCard = {
  uid: number;
  number: number;
  line: number;
  /** Issues the parser reported; shown until the teacher edits the card. */
  issues: ParseIssue[];
  draft: Draft;
  edited: boolean;
  removed: boolean;
};

export const MAX_PER_REQUEST = 200;

export function cardFromParsed(q: ParsedQuestion, uid: number): ImportCard {
  return {
    uid,
    number: q.number ?? uid,
    line: q.line,
    issues: q.issues,
    draft: {
      type: q.type,
      stem: q.stem,
      points: String(q.points),
      options: q.options.map((o) => ({ body: o.body, is_correct: o.is_correct })),
      model_answer: q.model_answer ?? "",
      rubric: q.rubric ?? "",
    },
    edited: false,
    removed: false,
  };
}

export const cardErrors = (card: ImportCard) => errorList(validateDraft(card.draft));

/** Issues to display: the parser's own until the card is edited; afterwards live errors plus the parser's warnings. */
export function displayIssues(card: ImportCard): ParseIssue[] {
  if (!card.edited && card.issues.some((i) => i.level === "error")) return card.issues;
  const live = cardErrors(card).map((message): ParseIssue => ({ level: "error", code: "LIVE", message }));
  return [...live, ...card.issues.filter((i) => i.level === "warning")];
}
