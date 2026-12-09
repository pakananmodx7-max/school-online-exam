import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";

/** Exams and subjects the caller may open a score report of. */
export const GET = route(async () => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const { data, error } = await supabase.rpc("report_index");
  if (error) throw dbError(error);
  return ok(data);
});
