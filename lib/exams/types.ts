/** Shapes returned by /api/teacher/**, /api/admin/exams/** and /api/student/exams. Client-safe (types only). */

export type Subject = { id: string; code: string; name: string };
export type ClassroomOption = { id: string; name: string; grade_level: string; academic_year: number; student_count: number };
export type Lookups = { subjects: Subject[]; classrooms: ClassroomOption[] };

export type QuestionType = "mcq" | "essay";
export type QuestionOption = { id: string; body: string; is_correct: boolean };
export type Question = {
  id: string;
  subject_id: string;
  subject: { code: string; name: string } | null;
  type: QuestionType;
  stem: string;
  points: number;
  difficulty: number | null;
  tags: string[];
  is_archived: boolean;
  revision: number;
  updated_at: string;
  options: QuestionOption[];
  model_answer: string | null;
  rubric: string | null;
  is_mine: boolean;
  can_edit: boolean;
  can_restore: boolean;
};
export type QuestionList = { items: Question[]; total: number; page: number; page_size: number };

/** Body for POST/PATCH /api/teacher/questions and each entry of import/commit `questions` (without subject_id). */
export type QuestionInput = {
  type: QuestionType;
  stem: string;
  points: number;
  difficulty?: number | null;
  tags?: string[];
  options?: { body: string; is_correct: boolean }[];
  model_answer?: string | null;
  rubric?: string | null;
};

export type ParseIssue = { level: "error" | "warning"; code: string; message: string };
export type ParsedQuestion = {
  number: number | null;
  line: number;
  type: QuestionType;
  stem: string;
  options: { label: string; body: string; is_correct: boolean }[];
  points: number;
  model_answer: string | null;
  rubric: string | null;
  issues: ParseIssue[];
};
export type ImportPreview = {
  source: { kind: "text" | "docx"; images: number; equations: number; tables: number; unlabelled_list_items: number };
  summary: { found: number; ready: number; need_fixing: number; unparsed_lines: number; missing_numbers: number[] };
  questions: ParsedQuestion[];
  unparsed: { line: number; text: string }[];
};
export type ImportCommitResult = { created: number; question_ids: string[]; added_to_exam: boolean; exam_error?: string };

export type ExamStatus = "draft" | "pending_approval" | "returned" | "approved" | "closed" | "archived";
export type VersionStatus = "pending" | "approved" | "returned" | "withdrawn" | "superseded";

export type ExamListItem = {
  id: string;
  title: string;
  subject: { code: string; name: string } | null;
  status: ExamStatus;
  opens_at: string | null;
  closes_at: string | null;
  duration_minutes: number | null;
  item_count: number;
  classrooms: string[];
  created_by_name: string | null;
  is_mine: boolean;
  updated_at: string;
  version_no: number | null;
  submitted_at: string | null;
  return_reason: string | null;
};

export type ExamPolicy = {
  max_unlocks: number;
  unlock_code_ttl_seconds: number;
  unlock_issuers: "exam_staff" | "admin_only";
  require_fullscreen: boolean;
  heartbeat_gap_action: "flag" | "lock";
  heartbeat_gap_seconds: number;
};

export type ExamVersionSummary = {
  id: string;
  version_no: number;
  status: VersionStatus;
  item_count: number;
  total_points: number;
  submitted_at: string;
  reviewed_at: string | null;
  review_note: string | null;
};

export type ExamDetail = {
  id: string;
  subject_id: string;
  subject: { code: string; name: string } | null;
  title: string;
  instructions: string | null;
  status: ExamStatus;
  opens_at: string | null;
  closes_at: string | null;
  duration_minutes: number | null;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  result_visibility: "total" | "per_item";
  results_release_at: string | null;
  results_released_at: string | null;
  approved_version_id: string | null;
  updated_at: string;
  created_by_name: string | null;
  is_mine: boolean;
  can_edit: boolean;
  can_reopen: boolean;
  total_points: number;
  items: { position: number; points: number; question: Question }[];
  classrooms: { id: string; name: string; grade_level: string; academic_year: number }[];
  versions: ExamVersionSummary[];
  policy: ExamPolicy | null;
};

/** Body for POST /api/teacher/exams and PATCH /api/teacher/exams/[id] (always the full object). */
export type ExamInput = {
  subject_id: string;
  title: string;
  instructions?: string | null;
  opens_at?: string | null; // ISO with offset
  closes_at?: string | null;
  duration_minutes?: number | null;
  shuffle_questions?: boolean;
  shuffle_options?: boolean;
  result_visibility?: "total" | "per_item";
  results_release_at?: string | null;
};

/** The frozen paper of one submission, as the Academic Admin reviews it. */
export type ExamVersionDetail = ExamVersionSummary & {
  exam_id: string;
  settings: ExamInput & { classroom_ids: string[] };
  items: {
    id: string;
    position: number;
    type: QuestionType;
    points: number;
    stem: string;
    options: QuestionOption[];
    model_answer: string | null;
    rubric: string | null;
  }[];
};

export type StudentExam = {
  id: string;
  title: string;
  subject_name: string;
  opens_at: string;
  closes_at: string;
  duration_minutes: number;
  item_count: number;
};
export type StudentExamList = { server_now: string; items: StudentExam[] };
