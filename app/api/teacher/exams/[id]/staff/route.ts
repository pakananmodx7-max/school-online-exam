import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { staffSchema } from "@/lib/validation/attempt-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Who proctors and who grades this exam, plus the teachers that can be chosen. */
export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase, profile } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const [exam, staff, directory] = await Promise.all([
    supabase.from("exams").select("id, created_by, status").eq("id", id).maybeSingle(),
    supabase.from("exam_staff").select("teacher_id, duty").eq("exam_id", id),
    supabase.rpc("staff_directory"),
  ]);
  for (const r of [exam, staff, directory]) if (r.error) throw dbError(r.error);
  if (!exam.data) throw new ApiError("NOT_FOUND", "Exam not found");
  const people = (directory.data ?? []) as { id: string; full_name: string; role: string }[];
  const name = new Map(people.map((p) => [p.id, p.full_name]));
  return ok({
    can_edit: (exam.data.created_by === profile.id || profile.role === "academic_admin") && !["archived", "cancelled"].includes(exam.data.status),
    staff: (staff.data ?? []).map((s) => ({ teacher_id: s.teacher_id, duty: s.duty, full_name: name.get(s.teacher_id) ?? null })),
    teachers: people,
  });
});

export const PUT = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, staffSchema);
  const { data, error } = await supabase.rpc("set_exam_staff", { p_exam_id: id, p_staff: body.staff });
  if (error) throw dbError(error);
  return ok({ count: data });
});
