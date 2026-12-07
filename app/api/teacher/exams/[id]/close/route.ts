import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Owner or admin: end the exam now. Open attempts are submitted with what was saved. */
export const POST = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase.rpc("close_exam", { p_exam_id: id });
  if (error) throw dbError(error);
  return ok({ status: "closed", attempts_submitted: data });
});
