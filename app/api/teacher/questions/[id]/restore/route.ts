import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Brings an archived question back into the bank. Owner or Academic Admin. */
export const POST = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { error } = await supabase.rpc("archive_question", { p_id: id, p_archived: false });
  if (error) throw dbError(error);
  return ok({ archived: false });
});
