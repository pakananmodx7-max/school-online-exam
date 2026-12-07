import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Issue a one-time unlock code for a locked attempt. The code is returned once
 * and cannot be fetched again; issuing again cancels the earlier code.
 */
export const POST = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase.rpc("issue_unlock_code", { p_attempt_id: id });
  if (error) throw dbError(error);
  return ok(data, 201);
});
