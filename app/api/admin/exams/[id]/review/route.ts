import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { reviewSchema } from "@/lib/validation/exam-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Approve the submitted version, or return it to the teacher with a reason. */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, reviewSchema);
  const { error } = await supabase.rpc("review_exam", { p_exam_id: id, p_decision: body.decision, p_note: body.note ?? null });
  if (error) throw dbError(error);
  return ok({ status: body.decision === "approve" ? "approved" : "returned" });
});
