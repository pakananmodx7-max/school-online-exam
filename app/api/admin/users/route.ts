import type { NextRequest } from "next/server";
import { createAccount, setStudentClassroom } from "@/lib/admin/accounts";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { createUserSchema, listUsersQuery } from "@/lib/validation/schemas";

export const GET = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const query = listUsersQuery.parse(Object.fromEntries(request.nextUrl.searchParams));

  const select = query.classroom_id
    ? "id, role, full_name, email, student_code, is_active, must_change_password, created_at, classroom_students!inner(classroom_id, classrooms(id, name, academic_year))"
    : "id, role, full_name, email, student_code, is_active, must_change_password, created_at, classroom_students(classroom_id, classrooms(id, name, academic_year))";

  let builder = supabase.from("profiles").select(select, { count: "exact" });
  if (query.role) builder = builder.eq("role", query.role);
  if (query.classroom_id) builder = builder.eq("classroom_students.classroom_id", query.classroom_id);
  if (query.q) {
    // Strip characters that have meaning in PostgREST filter syntax.
    const term = query.q.replace(/[%,()*\\"']/g, " ").trim();
    if (term) builder = builder.or(`full_name.ilike.%${term}%,student_code.ilike.%${term}%,email.ilike.%${term}%`);
  }

  const from = (query.page - 1) * query.page_size;
  const { data, error, count } = await builder
    .order("role")
    .order("student_code", { nullsFirst: false })
    .order("full_name")
    .range(from, from + query.page_size - 1);
  if (error) throw dbError(error);

  type Row = {
    id: string;
    role: string;
    full_name: string;
    email: string;
    student_code: string | null;
    is_active: boolean;
    must_change_password: boolean;
    created_at: string;
    classroom_students: { classrooms: { id: string; name: string; academic_year: number } | null }[];
  };

  return ok({
    items: ((data || []) as unknown as Row[]).map((u) => ({
      id: u.id,
      role: u.role,
      full_name: u.full_name,
      email: u.role === "student" ? null : u.email,
      student_code: u.student_code,
      is_active: u.is_active,
      must_change_password: u.must_change_password,
      created_at: u.created_at,
      classrooms: u.classroom_students.map((c) => c.classrooms).filter(Boolean),
    })),
    total: count ?? 0,
    page: query.page,
    page_size: query.page_size,
  });
});

export const POST = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const body = await parseJson(request, createUserSchema);

  let classroom: { id: string; academic_year: number } | null = null;
  if (body.role === "student" && body.classroom_id) {
    const { data, error } = await supabase
      .from("classrooms")
      .select("id, academic_year")
      .eq("id", body.classroom_id)
      .maybeSingle();
    if (error) throw dbError(error);
    if (!data) throw new ApiError("NOT_FOUND", "Classroom not found");
    classroom = data;
  }

  const created =
    body.role === "student"
      ? await createAccount(supabase, { role: "student", fullName: body.full_name, studentCode: body.student_code })
      : await createAccount(supabase, { role: body.role, fullName: body.full_name, email: body.email });

  if (classroom) await setStudentClassroom(supabase, created.id, classroom);

  // The temporary password is returned once and is not stored anywhere readable.
  return ok({ id: created.id, temporary_password: created.temporaryPassword }, 201);
});
