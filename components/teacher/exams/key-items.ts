import type { ExamDetail, ExamVersionDetail } from "@/lib/exams/types";
import type { KeyItem } from "./answer-key";

export function examKeyItems(exam: ExamDetail): KeyItem[] {
  return exam.items.map((i) => ({
    key: i.question.id,
    type: i.question.type,
    points: i.points,
    stem: i.question.stem,
    options: i.question.options,
    model_answer: i.question.model_answer,
    rubric: i.question.rubric,
    archived: i.question.is_archived,
  }));
}

export function versionKeyItems(version: ExamVersionDetail): KeyItem[] {
  return [...version.items]
    .sort((a, b) => a.position - b.position)
    .map((i) => ({
      key: i.id,
      type: i.type,
      points: i.points,
      stem: i.stem,
      options: i.options,
      model_answer: i.model_answer,
      rubric: i.rubric,
    }));
}
