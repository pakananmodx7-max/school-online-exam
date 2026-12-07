import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { reasonSchema } from "@/lib/validation/attempt-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Emergency cancellation. Nothing is deleted; attempts and answers are kept. */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, reasonSchema);
  const { data, error } = await supabase.rpc("cancel_exam", { p_exam_id: id, p_reason: body.reason });
  if (error) throw dbError(error);
  return ok({ status: "cancelled", attempts_cancelled: data });
});
