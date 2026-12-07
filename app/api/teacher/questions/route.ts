import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { loadQuestion, QUESTION_SELECT, toQuestion } from "@/lib/exams/queries";
import { listQuestionsQuery, questionSchema } from "@/lib/validation/exam-schemas";

export const GET = route(async (request: NextRequest) => {
  const { supabase, profile } = await requireRole(["teacher", "academic_admin"]);
  const viewer = { id: profile.id, isAdmin: profile.role === "academic_admin" };
  const query = listQuestionsQuery.parse(Object.fromEntries(request.nextUrl.searchParams));

  let builder = supabase.from("questions").select(QUESTION_SELECT, { count: "exact" }).eq("is_archived", query.archived === "1");
  if (query.subject_id) builder = builder.eq("subject_id", query.subject_id);
  if (query.type) builder = builder.eq("type", query.type);
  if (query.mine === "1") builder = builder.eq("owner_id", profile.id);
  if (query.q) {
    const term = query.q.replace(/[%_,()*\\"']/g, " ").trim();
    if (term) builder = builder.ilike("stem", `%${term}%`);
  }
  const from = (query.page - 1) * query.page_size;
  const { data, error, count } = await builder
    .order("updated_at", { ascending: false })
    .order("id")
    .range(from, from + query.page_size - 1);
  if (error) throw dbError(error);

  return ok({
    items: (data ?? []).map((row) => toQuestion(row, viewer)),
    total: count ?? 0,
    page: query.page,
    page_size: query.page_size,
  });
});

export const POST = route(async (request: NextRequest) => {
  const { supabase, profile } = await requireRole(["teacher", "academic_admin"]);
  const body = await parseJson(request, questionSchema);
  const { data: id, error } = await supabase.rpc("save_question", { p_id: null, p_question: body });
  if (error) throw dbError(error);
  return ok(await loadQuestion(supabase, id as string, { id: profile.id, isAdmin: profile.role === "academic_admin" }), 201);
});
