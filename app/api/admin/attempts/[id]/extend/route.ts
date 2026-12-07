import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { extendSchema } from "@/lib/validation/attempt-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Add time for one student. The change and its reason stay in the attempt's history. */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, extendSchema);
  const { data, error } = await supabase.rpc("extend_attempt", { p_attempt_id: id, p_minutes: body.minutes, p_reason: body.reason });
  if (error) throw dbError(error);
  return ok(data);
});
