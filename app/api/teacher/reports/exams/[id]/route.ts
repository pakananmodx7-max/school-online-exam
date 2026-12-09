import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { examClassroomTable, examReportTable, exportFormat, fileResponse, toCsv, toXlsx } from "@/lib/reports/export";
import type { ExamScoreReport } from "@/lib/reports/types";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Score report of one exam: every assigned student, a summary and a summary per
 * classroom. `?format=csv|xlsx` downloads it (`&view=classrooms` for the
 * per-classroom table in CSV); the download is written to the audit log.
 */
export const GET = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const format = exportFormat(request.nextUrl);
  if (format === "invalid") throw new ApiError("VALIDATION_ERROR", "format must be csv or xlsx");
  const { data, error } = await supabase.rpc("exam_score_report", { p_exam_id: id, p_export: format });
  if (error) throw dbError(error);
  if (!format) return ok(data);

  const report = data as ExamScoreReport;
  const name = `exam-scores-${report.exam.subject_code}-${id.slice(0, 8)}`;
  if (format === "xlsx") return fileResponse(await toXlsx([examReportTable(report), examClassroomTable(report)]), format, name);
  const byClassroom = request.nextUrl.searchParams.get("view") === "classrooms";
  return fileResponse(toCsv(byClassroom ? examClassroomTable(report) : examReportTable(report)), format, byClassroom ? `${name}-classrooms` : name);
});
