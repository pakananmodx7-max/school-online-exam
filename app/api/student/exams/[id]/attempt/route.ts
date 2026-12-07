import type { NextRequest } from "next/server";
import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { startSchema } from "@/lib/validation/attempt-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Start, or come back to, the student's attempt. Coming back issues a new
 * session id and the previous browser stops being accepted.
 */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["student"]);
  const id = uuid.parse((await params).id);
  const body = startSchema.parse(await request.json().catch(() => ({})));
  const { data, error } = await supabase.rpc("start_attempt", { p_exam_id: id, p_device: body.device ?? null });
  if (error) throw dbError(error);
  return ok(data);
});
