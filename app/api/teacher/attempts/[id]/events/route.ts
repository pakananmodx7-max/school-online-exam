import { ApiError } from "@/lib/api/errors";
import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Event history of one attempt, oldest first. RLS limits it to staff of the exam. */
export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data: attempt, error } = await supabase
    .from("attempts")
    .select("id, exam_id, student_id, status, started_at, deadline_at, submitted_at, submit_reason, unlock_count, violation_count")
    .eq("id", id)
    .maybeSingle();
  if (error) throw dbError(error);
  if (!attempt) throw new ApiError("NOT_FOUND", "Attempt not found");
  const { data: events, error: eventsError } = await supabase
    .from("attempt_events")
    .select("id, type, detail, created_at")
    .eq("attempt_id", id)
    .order("id", { ascending: false })
    .limit(1000);
  if (eventsError) throw dbError(eventsError);
  // The newest thousand, shown oldest first: a flood of old events cannot hide what happened last.
  return ok({ attempt, events: (events ?? []).reverse() });
});
