import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** The student's own result, only once released and only what the exam's settings allow. Never an answer key. */
export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["student"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase.rpc("get_my_result", { p_exam_id: id });
  if (error) throw dbError(error);
  return ok(data);
});
