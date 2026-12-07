import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Freezes the paper into a new version and sends it to the Academic Admin. */
export const POST = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase.rpc("submit_exam", { p_exam_id: id });
  if (error) throw dbError(error);
  return ok({ version_id: data, status: "pending_approval" });
});
