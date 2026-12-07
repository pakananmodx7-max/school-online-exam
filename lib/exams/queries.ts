import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { dbError } from "@/lib/api/handler";

type OptionRow = { id: string; body: string; position: number };
type KeyRow = { correct_option_id: string | null; model_answer: string | null; rubric: string | null };
type QuestionRow = {
  id: string;
  subject_id: string;
  owner_id: string;
  type: "mcq" | "essay";
  stem: string;
  points: number;
  difficulty: number | null;
  tags: string[];
  is_archived: boolean;
  revision: number;
  updated_at: string;
  subjects: { code: string; name: string } | null;
  question_options: OptionRow[];
  question_keys: KeyRow | KeyRow[] | null;
};

export const QUESTION_SELECT =
  "id, subject_id, owner_id, type, stem, points, difficulty, tags, is_archived, revision, updated_at, subjects(code, name), question_options(id, body, position), question_keys(correct_option_id, model_answer, rubric)";

/** Staff view of a bank question, answer key included. Never sent to students. */
export function toQuestion(row: unknown, viewer: { id: string; isAdmin: boolean }) {
  const q = row as QuestionRow;
  const key = Array.isArray(q.question_keys) ? q.question_keys[0] : q.question_keys;
  return {
    id: q.id,
    subject_id: q.subject_id,
    subject: q.subjects,
    type: q.type,
    stem: q.stem,
    points: Number(q.points),
    difficulty: q.difficulty,
    tags: q.tags,
    is_archived: q.is_archived,
    revision: q.revision,
    updated_at: q.updated_at,
    options: [...q.question_options]
      .sort((a, b) => a.position - b.position)
      .map((o) => ({ id: o.id, body: o.body, is_correct: o.id === key?.correct_option_id })),
    model_answer: key?.model_answer ?? null,
    rubric: key?.rubric ?? null,
    is_mine: q.owner_id === viewer.id,
    can_edit: (q.owner_id === viewer.id || viewer.isAdmin) && !q.is_archived,
    can_restore: (q.owner_id === viewer.id || viewer.isAdmin) && q.is_archived,
  };
}

export async function loadQuestion(supabase: SupabaseClient, id: string, viewer: { id: string; isAdmin: boolean }) {
  const { data, error } = await supabase.from("questions").select(QUESTION_SELECT).eq("id", id).maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Question not found");
  return toQuestion(data, viewer);
}

export const POLICY_COLUMNS =
  "max_unlocks, unlock_code_ttl_seconds, unlock_issuers, require_fullscreen, heartbeat_gap_action, heartbeat_gap_seconds";

/** Everything a teacher or admin needs to edit or review one exam. */
export async function loadExam(supabase: SupabaseClient, id: string, viewer: { id: string; isAdmin: boolean }) {
  const { data: exam, error } = await supabase
    .from("exams")
    .select(
      "id, subject_id, title, instructions, created_by, status, opens_at, closes_at, duration_minutes, shuffle_questions, shuffle_options, result_visibility, results_release_at, results_released_at, approved_version_id, created_at, updated_at, subjects(code, name)",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw dbError(error);
  if (!exam) throw new ApiError("NOT_FOUND", "Exam not found");

  const [questions, classrooms, versions, policy, creator] = await Promise.all([
    supabase.from("exam_questions").select(`position, points, questions(${QUESTION_SELECT})`).eq("exam_id", id).order("position"),
    supabase.from("exam_classrooms").select("classrooms(id, name, grade_level, academic_year)").eq("exam_id", id),
    supabase
      .from("exam_versions")
      .select("id, version_no, status, item_count, total_points, submitted_at, reviewed_at, review_note")
      .eq("exam_id", id)
      .order("version_no", { ascending: false }),
    supabase.from("exam_policies").select(POLICY_COLUMNS).eq("exam_id", id).maybeSingle(),
    supabase.from("profiles").select("full_name").eq("id", exam.created_by).maybeSingle(),
  ]);
  for (const result of [questions, classrooms, versions, policy]) if (result.error) throw dbError(result.error);

  const items = (questions.data ?? []).map((row) => ({
    position: row.position as number,
    points: Number(row.points),
    question: toQuestion(row.questions, viewer),
  }));
  const isMine = exam.created_by === viewer.id;

  return {
    id: exam.id,
    subject_id: exam.subject_id,
    subject: exam.subjects as unknown as { code: string; name: string } | null,
    title: exam.title,
    instructions: exam.instructions,
    status: exam.status as string,
    opens_at: exam.opens_at,
    closes_at: exam.closes_at,
    duration_minutes: exam.duration_minutes,
    shuffle_questions: exam.shuffle_questions,
    shuffle_options: exam.shuffle_options,
    result_visibility: exam.result_visibility,
    results_release_at: exam.results_release_at,
    results_released_at: exam.results_released_at,
    approved_version_id: exam.approved_version_id,
    updated_at: exam.updated_at,
    created_by_name: creator.data?.full_name ?? null,
    is_mine: isMine,
    can_edit: (isMine || viewer.isAdmin) && (exam.status === "draft" || exam.status === "returned"),
    can_reopen: (isMine || viewer.isAdmin) && (exam.status === "pending_approval" || exam.status === "approved"),
    total_points: items.reduce((sum, i) => sum + i.points, 0),
    items,
    classrooms: (classrooms.data ?? [])
      .map((r) => r.classrooms as unknown as { id: string; name: string; grade_level: string; academic_year: number })
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name, "th")),
    versions: (versions.data ?? []).map((v) => ({ ...v, total_points: Number(v.total_points) })),
    policy: policy.data,
  };
}
