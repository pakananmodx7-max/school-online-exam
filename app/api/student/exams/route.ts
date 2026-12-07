import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";

/** Approved exams for the student's classrooms: schedule only, no paper content. */
export const GET = route(async () => {
  const { supabase } = await requireRole(["student"]);
  const { data, error } = await supabase.rpc("student_exam_list");
  if (error) throw dbError(error);
  const rows = (data ?? []) as { id: string; title: string; subject_name: string; opens_at: string; closes_at: string; duration_minutes: number; item_count: number; server_now: string }[];
  return ok({ server_now: rows[0]?.server_now ?? new Date().toISOString(), items: rows.map((r) => ({ id: r.id, title: r.title, subject_name: r.subject_name, opens_at: r.opens_at, closes_at: r.closes_at, duration_minutes: r.duration_minutes, item_count: r.item_count })) });
});
