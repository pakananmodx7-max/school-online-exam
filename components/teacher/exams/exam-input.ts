import type { ExamDetail, ExamInput } from "@/lib/exams/types";

/** Full PATCH body from the saved exam, with some fields replaced. */
export function examInput(exam: ExamDetail, override: Partial<ExamInput> = {}): ExamInput {
  return {
    subject_id: exam.subject_id,
    title: exam.title,
    instructions: exam.instructions,
    opens_at: exam.opens_at,
    closes_at: exam.closes_at,
    duration_minutes: exam.duration_minutes,
    shuffle_questions: exam.shuffle_questions,
    shuffle_options: exam.shuffle_options,
    result_visibility: exam.result_visibility,
    results_release_at: exam.results_release_at,
    ...override,
  };
}
