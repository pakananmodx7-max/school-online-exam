import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Counts and one row per assigned student. For staff of the exam and admins. */
export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase.rpc("exam_monitor", { p_exam_id: id });
  if (error) throw dbError(error);
  const students = (data.students ?? []) as { status: string }[];
  const count = (status: string) => students.filter((s) => s.status === status).length;
  return ok({
    ...data,
    counts: {
      assigned: students.length,
      not_started: count("not_started"),
      in_progress: count("in_progress"),
      locked: count("locked"),
      suspended: count("suspended"),
      submitted: count("submitted"),
      cancelled: count("cancelled"),
    },
  });
});
