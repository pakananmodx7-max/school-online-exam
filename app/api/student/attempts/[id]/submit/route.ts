import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { submitSchema } from "@/lib/validation/attempt-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Final submission. Repeating it returns the same outcome. Never returns a score. */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["student"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, submitSchema);
  const { data, error } = await supabase.rpc("submit_attempt", {
    p_attempt_id: id, p_session_id: body.session_id, p_idempotency_key: body.idempotency_key,
  });
  if (error) throw dbError(error);
  return ok(data);
});
