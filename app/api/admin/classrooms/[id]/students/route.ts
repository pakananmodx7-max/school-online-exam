import type { NextRequest } from "next/server";
import { setStudentClassroom } from "@/lib/admin/accounts";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { classroomStudentsSchema, uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase
    .from("classroom_students")
    .select("seat_no, profiles(id, full_name, student_code, is_active)")
    .eq("classroom_id", id);
  if (error) throw dbError(error);
  type P = { id: string; full_name: string; student_code: string; is_active: boolean };
  const items = (data || [])
    .filter((r) => r.profiles)
    .map((r) => ({ ...(r.profiles as unknown as P), seat_no: r.seat_no as number | null }))
    .sort((a, b) => (a.seat_no ?? 1000) - (b.seat_no ?? 1000) || a.student_code.localeCompare(b.student_code));
  return ok({ items });
});

export const PUT = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, classroomStudentsSchema);

  const { data: classroom, error } = await supabase
    .from("classrooms")
    .select("id, academic_year")
    .eq("id", id)
    .maybeSingle();
  if (error) throw dbError(error);
  if (!classroom) throw new ApiError("NOT_FOUND", "Classroom not found");

  if (body.remove.length > 0) {
    const { error: removeError } = await supabase
      .from("classroom_students")
      .delete()
      .eq("classroom_id", id)
      .in("student_id", body.remove);
    if (removeError) throw dbError(removeError);
  }
  for (const studentId of body.add) {
    await setStudentClassroom(supabase, studentId, classroom);
  }
  return ok({ added: body.add.length, removed: body.remove.length });
});
