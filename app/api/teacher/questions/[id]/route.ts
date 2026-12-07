import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { loadQuestion } from "@/lib/exams/queries";
import { questionSchema } from "@/lib/validation/exam-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase, profile } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  return ok(await loadQuestion(supabase, id, { id: profile.id, isAdmin: profile.role === "academic_admin" }));
});

export const PATCH = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase, profile } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, questionSchema);
  const { error } = await supabase.rpc("save_question", { p_id: id, p_question: body });
  if (error) throw dbError(error);
  return ok(await loadQuestion(supabase, id, { id: profile.id, isAdmin: profile.role === "academic_admin" }));
});

/** Archives the question. Exam versions that already contain it are unaffected. */
export const DELETE = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const { error } = await supabase.rpc("archive_question", { p_id: id, p_archived: true });
  if (error) throw dbError(error);
  return ok({ archived: true });
});
