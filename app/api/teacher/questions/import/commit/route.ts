import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { importCommitSchema } from "@/lib/validation/exam-schemas";

/**
 * Saves questions the teacher has checked in the preview. All or nothing:
 * every question is validated again here and in the database, and one invalid
 * question means none are saved.
 */
export const POST = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const body = await parseJson(request, importCommitSchema);

  const { data: ids, error } = await supabase.rpc("import_questions", {
    p_subject_id: body.subject_id,
    p_questions: body.questions,
  });
  if (error) throw dbError(error);
  const created = ids as string[];

  let addedToExam = false;
  if (body.exam_id) {
    const { data: existing, error: listError } = await supabase
      .from("exam_questions")
      .select("question_id, points")
      .eq("exam_id", body.exam_id)
      .order("position");
    if (listError) throw dbError(listError);
    const { error: setError } = await supabase.rpc("set_exam_questions", {
      p_exam_id: body.exam_id,
      p_items: [
        ...(existing ?? []).map((e) => ({ question_id: e.question_id, points: Number(e.points) })),
        ...created.map((id) => ({ question_id: id })),
      ],
    });
    // The questions are saved in the bank either way; say so if the exam step failed.
    if (setError) {
      const mapped = dbError(setError);
      return ok({ created: created.length, question_ids: created, added_to_exam: false, exam_error: mapped.code }, 201);
    }
    addedToExam = true;
  }

  return ok({ created: created.length, question_ids: created, added_to_exam: addedToExam }, 201);
});
