import type { NextRequest } from "next/server";
import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { auditQuerySchema } from "@/lib/validation/report-schemas";

/**
 * Audit log, newest first. Read-only: there is no route that changes it, and
 * the table refuses UPDATE, DELETE and TRUNCATE for every database role.
 */
export const GET = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const q = auditQuerySchema.parse(Object.fromEntries(request.nextUrl.searchParams));
  const { data, error } = await supabase.rpc("audit_log_search", {
    p_user: q.user ?? null, p_action: q.action ?? null, p_from: q.from ?? null, p_to: q.to ?? null,
    p_before_id: q.before ?? null, p_limit: q.limit ?? 50,
  });
  if (error) throw dbError(error);
  return ok(data);
});
