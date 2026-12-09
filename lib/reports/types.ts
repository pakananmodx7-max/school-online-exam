/** Shapes returned by the report functions in migration 0009. Scores only; never keys. */

export type ReportSummary = {
  assigned: number;
  attended: number;
  absent: number;
  submitted: number;
  final_count: number;
  provisional_count: number;
  average: number | null;
  highest: number | null;
  lowest: number | null;
  auto_average: number | null;
  essay_average: number | null;
};

export type ReportExamHead = {
  id: string;
  title: string;
  status: string;
  subject_id: string;
  subject_code: string;
  subject_name: string;
  opens_at: string | null;
  closes_at: string | null;
  total_points: number;
  auto_points: number;
  essay_points: number;
  /** False while a student can still be sitting the exam: "absent" then means "not started yet". */
  exam_over: boolean;
  results_visible: boolean;
};

export type AttemptReportStatus = "not_started" | "in_progress" | "locked" | "suspended" | "submitted" | "cancelled";

export type ReportStudentRow = {
  student_id: string;
  student_code: string;
  full_name: string;
  classroom_id: string;
  classroom: string;
  seat_no: number | null;
  attempt_id: string | null;
  status: AttemptReportStatus;
  submitted_at: string | null;
  auto_score: number | null;
  essay_score: number | null;
  score: number | null;
  /** False while an answered essay is still ungraded: the score is provisional. */
  is_final: boolean | null;
  violation_count: number;
  unlock_count: number;
};

export type ExamScoreReport = {
  exam: ReportExamHead;
  summary: ReportSummary;
  classrooms: ({ classroom_id: string; classroom: string } & ReportSummary)[];
  students: ReportStudentRow[];
};

export type SubjectScoreReport = {
  subject: { id: string; code: string; name: string };
  exams: (ReportExamHead & ReportSummary)[];
  totals: { exams: number } & Pick<ReportSummary, "assigned" | "attended" | "absent" | "submitted" | "final_count" | "provisional_count">;
};

export type StudentScoreReport = {
  student: {
    id: string;
    student_code: string;
    full_name: string;
    classrooms: { classroom: string; academic_year: number; seat_no: number | null }[];
  };
  exams: (ReportExamHead & {
    attempt_status: AttemptReportStatus;
    submitted_at: string | null;
    auto_score: number | null;
    essay_score: number | null;
    score: number | null;
    is_final: boolean | null;
    classroom: string;
    seat_no: number | null;
  })[];
};

export type ReportIndex = {
  exams: { id: string; title: string; status: string; subject_id: string; subject_code: string; subject_name: string; opens_at: string | null; closes_at: string | null }[];
  subjects: { id: string; code: string; name: string; exam_count: number }[];
};

export type AuditLogItem = {
  id: number;
  created_at: string;
  action: string;
  actor_id: string | null;
  actor_role: string | null;
  actor_name: string | null;
  actor_code: string | null;
  entity_type: string;
  entity_id: string | null;
  target_name: string | null;
  target_code: string | null;
  detail: Record<string, unknown>;
  ip: string | null;
};
export type AuditLogPage = { items: AuditLogItem[]; next_before_id: number | null };
