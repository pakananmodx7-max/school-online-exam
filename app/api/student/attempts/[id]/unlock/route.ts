import type { NextRequest } from "next/server";
import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { unlockSchema } from "@/lib/validation/attempt-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Redeem the one-time code the teacher gave. On success a new session id comes back. */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["student"]);
  const id = uuid.parse((await params).id);
  const parsed = unlockSchema.safeParse(await request.json().catch(() => null));
  // A malformed code is still a failed try: let the database count it.
  const code = parsed.success ? parsed.data.code : "";
  const { data, error } = await supabase.rpc("redeem_unlock_code", { p_attempt_id: id, p_code: code });
  if (error) throw dbError(error);
  return ok(data);
});
