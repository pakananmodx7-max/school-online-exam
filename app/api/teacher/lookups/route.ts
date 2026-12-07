import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";

/** Subjects and classrooms for the pickers on teacher screens. */
export const GET = route(async () => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const [subjects, classrooms] = await Promise.all([
    supabase.from("subjects").select("id, code, name").eq("is_active", true).order("code"),
    supabase
      .from("classrooms")
      .select("id, name, grade_level, academic_year, classroom_students(count)")
      .order("academic_year", { ascending: false })
      .order("name"),
  ]);
  if (subjects.error) throw dbError(subjects.error);
  if (classrooms.error) throw dbError(classrooms.error);
  return ok({
    subjects: subjects.data,
    classrooms: (classrooms.data ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      grade_level: c.grade_level,
      academic_year: c.academic_year,
      student_count: (c.classroom_students as unknown as { count: number }[])[0]?.count ?? 0,
    })),
  });
});
