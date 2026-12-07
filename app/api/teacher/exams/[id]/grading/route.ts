import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Essay questions with their rubric and every assigned student, by classroom then seat number. */
export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase.rpc("grading_overview", { p_exam_id: id });
  if (error) throw dbError(error);
  return ok(data);
});
