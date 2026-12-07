import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { POLICY_COLUMNS } from "@/lib/exams/queries";
import { policySchema } from "@/lib/validation/exam-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase.from("exam_policies").select(POLICY_COLUMNS).eq("exam_id", id).maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Exam not found");
  return ok(data);
});

export const PUT = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, policySchema);
  const { error } = await supabase.rpc("set_exam_policy", { p_exam_id: id, p_policy: body });
  if (error) throw dbError(error);
  return ok(body);
});
