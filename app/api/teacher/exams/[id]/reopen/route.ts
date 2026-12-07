import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Takes a submitted or approved exam back to draft so it can be edited.
 * An existing approval is withdrawn; the exam must be approved again.
 */
export const POST = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { error } = await supabase.rpc("reopen_exam", { p_exam_id: id });
  if (error) throw dbError(error);
  return ok({ status: "draft" });
});
