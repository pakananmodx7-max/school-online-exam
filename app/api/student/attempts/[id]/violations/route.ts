import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { violationSchema } from "@/lib/validation/attempt-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** The page reports what it observed. The database decides whether that locks or suspends. */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["student"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, violationSchema);
  const { data, error } = await supabase.rpc("report_violation", {
    p_attempt_id: id, p_session_id: body.session_id, p_type: body.type, p_client_event_id: body.client_event_id, p_detail: {},
  });
  if (error) throw dbError(error);
  return ok(data);
});
