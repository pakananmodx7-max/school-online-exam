import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };
type Row = { state: "not_checked" | "ready" | "needs_fix" };

/** Every assigned student with their latest device check. */
export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase.rpc("device_readiness", { p_exam_id: id });
  if (error) throw dbError(error);
  const students = (data.students ?? []) as Row[];
  const count = (state: Row["state"]) => students.filter((s) => s.state === state).length;
  return ok({ ...data, counts: { assigned: students.length, ready: count("ready"), needs_fix: count("needs_fix"), not_checked: count("not_checked") } });
});
