import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { publicationSchema } from "@/lib/validation/grading-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Release results now, schedule them, or take them back. Owner or admin; audit-logged. */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, publicationSchema);
  const { data, error } = await supabase.rpc("set_result_publication", {
    p_exam_id: id, p_action: body.action,
    p_release_at: body.action === "schedule" ? body.release_at : null,
    p_visibility: body.visibility ?? null,
  });
  if (error) throw dbError(error);
  return ok(data);
});
