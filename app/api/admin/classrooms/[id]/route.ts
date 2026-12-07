import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { classroomSchema, uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, classroomSchema);
  const { data, error } = await supabase
    .from("classrooms")
    .update(body)
    .eq("id", id)
    .select("id, name, grade_level, academic_year")
    .maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Classroom not found");
  return ok(data);
});

export const DELETE = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const { data, error } = await supabase.from("classrooms").delete().eq("id", id).select("id").maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw new ApiError("NOT_FOUND", "Classroom not found");
  return ok({ deleted: true });
});
