import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { classroomSchema } from "@/lib/validation/schemas";

export const GET = route(async () => {
  const { supabase } = await requireRole(["academic_admin"]);
  const { data, error } = await supabase
    .from("classrooms")
    .select("id, name, grade_level, academic_year, classroom_students(count)")
    .order("academic_year", { ascending: false })
    .order("name");
  if (error) throw dbError(error);
  return ok({
    items: (data || []).map((c) => ({
      id: c.id,
      name: c.name,
      grade_level: c.grade_level,
      academic_year: c.academic_year,
      student_count: (c.classroom_students as unknown as { count: number }[])[0]?.count ?? 0,
    })),
  });
});

export const POST = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const body = await parseJson(request, classroomSchema);
  const { data, error } = await supabase
    .from("classrooms")
    .insert(body)
    .select("id, name, grade_level, academic_year")
    .single();
  if (error) throw dbError(error);
  return ok(data, 201);
});
