import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/**
 * State of the attempt and, only while it is in progress, the paper and saved
 * answers. Runtime answers are `{ ok, reason?, status, server_now, deadline_at, … }`
 * with HTTP 200 even when refused, because the page needs the state either way.
 */
export const GET = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["student"]);
  const id = uuid.parse((await params).id);
  const session = uuid.safeParse(request.nextUrl.searchParams.get("session_id"));
  if (!session.success) throw new ApiError("VALIDATION_ERROR", "session_id is required");
  const { data, error } = await supabase.rpc("get_attempt_paper", { p_attempt_id: id, p_session_id: session.data });
  if (error) throw dbError(error);
  return ok(data);
});
