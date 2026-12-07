import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { examSchema, listExamsQuery } from "@/lib/validation/exam-schemas";

type Row = {
  id: string;
  title: string;
  status: string;
  opens_at: string | null;
  closes_at: string | null;
  duration_minutes: number | null;
  created_by: string;
  updated_at: string;
  subjects: { code: string; name: string } | null;
  exam_questions: { count: number }[];
  exam_classrooms: { classrooms: { name: string } | null }[];
  exam_versions: { version_no: number; status: string; submitted_at: string; review_note: string | null }[];
};

/** Teachers see their own exams; an Academic Admin sees all (RLS decides). */
export const GET = route(async (request: NextRequest) => {
  const { supabase, profile } = await requireRole(["teacher", "academic_admin"]);
  const query = listExamsQuery.parse(Object.fromEntries(request.nextUrl.searchParams));

  let builder = supabase
    .from("exams")
    .select(
      "id, title, status, opens_at, closes_at, duration_minutes, created_by, updated_at, subjects(code, name), exam_questions(count), exam_classrooms(classrooms(name)), exam_versions!exam_versions_exam_id_fkey(version_no, status, submitted_at, review_note)",
    );
  if (query.status) builder = builder.eq("status", query.status);
  else builder = builder.neq("status", "archived");
  if (query.mine === "1") builder = builder.eq("created_by", profile.id);

  const { data, error } = await builder.order("opens_at", { ascending: true, nullsFirst: false }).order("updated_at", { ascending: false }).limit(500);
  if (error) throw dbError(error);
  const rows = (data ?? []) as unknown as Row[];

  const creatorIds = [...new Set(rows.map((r) => r.created_by))];
  const names = new Map<string, string>();
  if (creatorIds.length > 0) {
    const { data: people } = await supabase.from("profiles").select("id, full_name").in("id", creatorIds);
    for (const p of people ?? []) names.set(p.id, p.full_name);
  }

  return ok({
    items: rows.map((r) => {
      const latest = [...r.exam_versions].sort((a, b) => b.version_no - a.version_no)[0];
      return {
        id: r.id,
        title: r.title,
        subject: r.subjects,
        status: r.status,
        opens_at: r.opens_at,
        closes_at: r.closes_at,
        duration_minutes: r.duration_minutes,
        item_count: r.exam_questions[0]?.count ?? 0,
        classrooms: r.exam_classrooms.map((c) => c.classrooms?.name).filter(Boolean).sort(),
        created_by_name: names.get(r.created_by) ?? null,
        is_mine: r.created_by === profile.id,
        updated_at: r.updated_at,
        version_no: latest?.version_no ?? null,
        submitted_at: latest && r.status === "pending_approval" ? latest.submitted_at : null,
        return_reason: latest && r.status === "returned" ? latest.review_note : null,
      };
    }),
  });
});

export const POST = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const body = await parseJson(request, examSchema);
  const { data: id, error } = await supabase.rpc("save_exam", { p_id: null, p_exam: body });
  if (error) throw dbError(error);
  return ok({ id }, 201);
});
