import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { exportFormat, fileResponse, subjectReportTable, toCsv, toXlsx } from "@/lib/reports/export";
import type { SubjectScoreReport } from "@/lib/reports/types";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Score report of one subject: one line per exam the caller may see scores of. */
export const GET = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const format = exportFormat(request.nextUrl);
  if (format === "invalid") throw new ApiError("VALIDATION_ERROR", "format must be csv or xlsx");
  const { data, error } = await supabase.rpc("subject_score_report", { p_subject_id: id, p_export: format });
  if (error) throw dbError(error);
  if (!format) return ok(data);

  const report = data as SubjectScoreReport;
  const table = subjectReportTable(report);
  return fileResponse(format === "xlsx" ? await toXlsx([table]) : toCsv(table), format, `subject-scores-${report.subject.code}`);
});
