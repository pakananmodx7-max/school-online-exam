import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { unlockSchema } from "@/lib/validation/attempt-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Redeem the one-time code the teacher gave. On success a new session id comes back. */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["student"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, unlockSchema);
  // A malformed code is still a failed try: the database checks the format and counts it.
  const { data, error } = await supabase.rpc("redeem_unlock_code", {
    p_attempt_id: id, p_session_id: body.session_id, p_code: body.code.slice(0, 20),
  });
  if (error) throw dbError(error);
  return ok(data);
});
