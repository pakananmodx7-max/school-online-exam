import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { POLICY_COLUMNS } from "@/lib/exams/queries";
import { policySchema } from "@/lib/validation/exam-schemas";

/** Default unlock policy copied into every newly created exam. */
export const GET = route(async () => {
  const { supabase } = await requireRole(["academic_admin"]);
  const { data, error } = await supabase.from("system_settings").select(POLICY_COLUMNS).single();
  if (error) throw dbError(error);
  return ok(data);
});

export const PUT = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const body = await parseJson(request, policySchema);
  const { error } = await supabase.rpc("set_default_exam_policy", { p_policy: body });
  if (error) throw dbError(error);
  return ok(body);
});
