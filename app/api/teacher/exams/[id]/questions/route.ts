import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { examQuestionsSchema } from "@/lib/validation/exam-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Replaces the paper: bank questions in order, with points per question. */
export const PUT = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, examQuestionsSchema);
  const { data, error } = await supabase.rpc("set_exam_questions", { p_exam_id: id, p_items: body.items });
  if (error) throw dbError(error);
  return ok({ count: data });
});
