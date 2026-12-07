import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { gradeSchema } from "@/lib/validation/grading-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string; itemId: string }> };

/** Saves the score and comment of one essay answer. The database checks who may grade and the range. */
export const PUT = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const p = await params;
  const body = await parseJson(request, gradeSchema);
  const { data, error } = await supabase.rpc("grade_essay", {
    p_attempt_id: uuid.parse(p.id), p_item_id: uuid.parse(p.itemId),
    p_points: body.points, p_feedback: body.feedback ?? null, p_reason: body.reason ?? null,
  });
  if (error) throw dbError(error);
  return ok(data);
});
