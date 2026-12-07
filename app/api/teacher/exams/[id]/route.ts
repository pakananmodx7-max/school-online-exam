import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { loadExam } from "@/lib/exams/queries";
import { examSchema } from "@/lib/validation/exam-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase, profile } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  return ok(await loadExam(supabase, id, { id: profile.id, isAdmin: profile.role === "academic_admin" }));
});

/** Editing is possible only while the exam is a draft or was returned. */
export const PATCH = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, examSchema);
  const { error } = await supabase.rpc("save_exam", { p_id: id, p_exam: body });
  if (error) throw dbError(error);
  return ok({ id });
});

export const DELETE = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { error } = await supabase.rpc("archive_exam", { p_exam_id: id });
  if (error) throw dbError(error);
  return ok({ archived: true });
});
