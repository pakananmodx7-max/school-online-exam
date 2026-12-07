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

export type ExamStatus = "draft" | "pending_approval" | "returned" | "approved" | "closed" | "cancelled" | "archived";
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
  exam_status: "approved" | "closed" | "cancelled";
  attempt_id: string | null;
  attempt_status: AttemptStatus | null;
  /** True once the student has submitted and results are released. */
  result_available: boolean;
};
export type StudentExamList = { server_now: string; items: StudentExam[] };

// ---------------------------------------------------------------- exam runtime (Day 3)

export type AttemptStatus = "in_progress" | "locked" | "suspended" | "submitted" | "cancelled";

/** Returned by every student runtime endpoint (HTTP 200 even when `ok` is false). */
export type AttemptState = {
  ok: boolean;
  /** Why the request was refused: SESSION_REPLACED, ATTEMPT_LOCKED, ATTEMPT_SUSPENDED, ATTEMPT_SUBMITTED, ATTEMPT_CANCELLED, ATTEMPT_NOT_LOCKED, UNLOCK_CODE_INVALID, UNLOCK_LIMIT_REACHED */
  reason?: string;
  attempt_id: string;
  status: AttemptStatus;
  /** Server clock. Compute the countdown from deadline_at - server_now, never from the device clock. */
  server_now: string;
  deadline_at: string;
  started_at: string;
  submitted_at: string | null;
  unlocks_used: number;
  max_unlocks: number;
  require_fullscreen: boolean;
};
/** POST /api/student/exams/[id]/attempt */
export type AttemptStart = AttemptState & { session_id: string | null; resumed: boolean };

export type PaperItem = {
  id: string;
  type: QuestionType;
  points: number;
  stem: string;
  /** Already in the order to show. Empty for essays. */
  options: { id: string; body: string }[];
};
export type SavedAnswer = { item_id: string; option_id: string | null; text: string | null; seq: number };
/** GET /api/student/attempts/[id]?session_id= — items and answers are null unless status is in_progress. */
export type AttemptPaper = AttemptState & {
  exam: { id: string; title: string; instructions: string | null; subject_name: string };
  items?: PaperItem[] | null;
  answers?: SavedAnswer[] | null;
};
/** POST /api/student/attempts/[id]/sync  body { session_id, answers: [{ item_id, option_id?, text?, seq }] } */
export type SyncResult = AttemptState & { accepted: { item_id: string; seq: number }[] };
/** POST /api/student/attempts/[id]/unlock  body { code } */
export type UnlockResult = AttemptState & { session_id?: string; tries_left?: number };
/** POST /api/student/attempts/[id]/submit  body { idempotency_key } */
export type SubmitResult = AttemptState & { already_submitted?: boolean };
export type ViolationType = "tab_hidden" | "window_blur" | "fullscreen_exit";

export type MonitorStatus = AttemptStatus | "not_started";
export type MonitorStudent = {
  student_id: string;
  student_code: string;
  full_name: string;
  classroom: string;
  attempt_id: string | null;
  status: MonitorStatus;
  started_at: string | null;
  deadline_at: string | null;
  last_seen_at: string | null;
  submitted_at: string | null;
  submit_reason: "student" | "timeout" | "exam_closed" | "admin" | null;
  unlocks_used: number;
  violations: number;
  answered: number;
};
/** GET /api/teacher/exams/[id]/monitor */
export type ExamMonitor = {
  server_now: string;
  exam: {
    id: string; title: string; status: ExamStatus; opens_at: string; closes_at: string; duration_minutes: number;
    item_count: number; max_unlocks: number; unlock_issuers: "exam_staff" | "admin_only";
    can_issue_codes: boolean; can_close: boolean; is_admin: boolean;
  };
  students: MonitorStudent[];
  counts: { assigned: number; not_started: number; in_progress: number; locked: number; suspended: number; submitted: number; cancelled: number };
};
/** POST /api/teacher/attempts/[id]/unlock-code (201). Shown once. */
export type IssuedCode = { code: string; expires_at: string; unlocks_used: number; max_unlocks: number };
/** GET /api/teacher/attempts/[id]/events */
export type AttemptEvents = {
  attempt: { id: string; exam_id: string; student_id: string; status: AttemptStatus; started_at: string; deadline_at: string; submitted_at: string | null; submit_reason: string | null; unlock_count: number; violation_count: number };
  events: { id: number; type: string; detail: Record<string, unknown>; created_at: string }[];
};
/** GET /api/teacher/exams/[id]/staff ; PUT body { staff: [{ teacher_id, duty }] } */
export type ExamStaff = {
  can_edit: boolean;
  staff: { teacher_id: string; duty: "owner" | "proctor" | "grader"; full_name: string | null }[];
  teachers: { id: string; full_name: string; role: string }[];
};

// ---------------------------------------------------------------- grading, results, device checks (Day 4)

export type GradingState = "not_submitted" | "nothing_to_grade" | "pending" | "partial" | "done";

export type GradingStudent = {
  student_id: string;
  student_code: string;
  full_name: string;
  classroom: string;
  seat_no: number | null;
  attempt_id: string | null;
  attempt_status: AttemptStatus | "not_started";
  submitted_at: string | null;
  /** Multiple-choice score; null until submitted. */
  auto_score: number | null;
  essay_score: number | null;
  essay_answered: number;
  essay_graded: number;
  /** Every answered essay has a score. */
  is_final: boolean;
  total_score: number | null;
  grading: GradingState;
};

export type EssayItemKey = { id: string; position: number; points: number; stem: string; model_answer: string | null; rubric: string | null };

export type ResultPublication = {
  result_visibility: "total" | "per_item";
  results_release_at: string | null;
  results_released_at: string | null;
  /** What students get right now. */
  results_visible: boolean;
};

export type GradingOverview = {
  exam: ResultPublication & {
    id: string; title: string; status: ExamStatus; total_points: number; item_count: number;
    can_grade: boolean; can_publish: boolean;
  };
  essay_items: EssayItemKey[];
  students: GradingStudent[];
};

export type GradingAttemptItem = {
  item_id: string; position: number; max_points: number; stem: string;
  model_answer: string | null; rubric: string | null;
  answer: string | null; answered: boolean;
  points: number | null; feedback: string | null; graded_at: string | null; graded_by_name: string | null;
};

export type GradingAttempt = {
  attempt_id: string; exam_id: string; status: AttemptStatus; submitted_at: string | null; auto_score: number | null;
  student: { student_id: string; student_code: string; full_name: string };
  items: GradingAttemptItem[];
  results_visible: boolean;
};

export type GradeSaved = { attempt_id: string; auto_score: number; essay_score: number; essay_answered: number; essay_graded: number; is_final: boolean };

export type MyResultItem = {
  number: number; type: "mcq" | "essay"; max_points: number;
  /** null while an essay is waiting to be graded. */
  points: number | null; graded: boolean; answered: boolean; feedback: string | null;
};

export type MyResult = {
  exam: { id: string; title: string; subject_name: string };
  attempt_status: AttemptStatus;
  submitted_at: string | null;
  server_now: string;
} & (
  | { available: false; why: "NOT_SUBMITTED" | "NOT_RELEASED"; release_at?: string | null }
  | {
      available: true; visibility: "total" | "per_item"; total_points: number;
      /** False while essays are still being graded: `score` is then the multiple-choice part only. */
      is_final: boolean;
      auto_score: number; essay_score: number | null; score: number; essay_pending: number;
      items: MyResultItem[] | null;
    }
);

export type DeviceCheckInput = {
  exam_id?: string | null;
  fullscreen_ok: boolean; visibility_ok: boolean; storage_ok: boolean; connection_ok: boolean;
  latency_ms?: number | null; clock_skew_seconds?: number | null; screen?: string | null; touch_points?: number | null;
};

export type DeviceCheckSaved = { id: number; checked_at: string; ready: boolean; browser: string; os: string; device_type: "desktop" | "tablet" | "phone" | "unknown" };

export type ReadinessStudent = {
  student_id: string; student_code: string; full_name: string; classroom: string; seat_no: number | null;
  state: "not_checked" | "ready" | "needs_fix";
  check: null | {
    checked_at: string; for_this_exam: boolean; browser: string | null; os: string | null;
    device_type: "desktop" | "tablet" | "phone" | "unknown"; screen: string | null;
    fullscreen_ok: boolean; visibility_ok: boolean; storage_ok: boolean; connection_ok: boolean;
    latency_ms: number | null; clock_skew_seconds: number | null;
  };
};

export type DeviceReadiness = {
  server_now: string;
  exam: { id: string; title: string; status: ExamStatus; opens_at: string | null; closes_at: string | null; require_fullscreen: boolean };
  students: ReadinessStudent[];
  counts: { assigned: number; ready: number; needs_fix: number; not_checked: number };
};
