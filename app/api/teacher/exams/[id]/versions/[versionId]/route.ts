import { ApiError } from "@/lib/api/errors";
import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string; versionId: string }> };
type Item = {
  id: string;
  position: number;
  type: "mcq" | "essay";
  points: number;
  content: { stem: string; options: { id: string; body: string }[] };
  exam_item_keys: { correct_option_id: string | null; model_answer: string | null; rubric: string | null } | { correct_option_id: string | null; model_answer: string | null; rubric: string | null }[] | null;
};

/** The frozen paper of one version, with its answer key. Staff of the exam only. */
export const GET = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const { id, versionId } = await params;
  uuid.parse(id);
  uuid.parse(versionId);

  const { data: version, error } = await supabase
    .from("exam_versions")
    .select("id, exam_id, version_no, status, settings, item_count, total_points, submitted_at, reviewed_at, review_note")
    .eq("id", versionId)
    .eq("exam_id", id)
    .maybeSingle();
  if (error) throw dbError(error);
  if (!version) throw new ApiError("NOT_FOUND", "Version not found");

  const { data: items, error: itemsError } = await supabase
    .from("exam_items")
    .select("id, position, type, points, content, exam_item_keys(correct_option_id, model_answer, rubric)")
    .eq("exam_version_id", versionId)
    .order("position");
  if (itemsError) throw dbError(itemsError);

  return ok({
    ...version,
    total_points: Number(version.total_points),
    items: ((items ?? []) as unknown as Item[]).map((item) => {
      const key = Array.isArray(item.exam_item_keys) ? item.exam_item_keys[0] : item.exam_item_keys;
      return {
        id: item.id,
        position: item.position,
        type: item.type,
        points: Number(item.points),
        stem: item.content.stem,
        options: item.content.options.map((o) => ({ ...o, is_correct: o.id === key?.correct_option_id })),
        model_answer: key?.model_answer ?? null,
        rubric: key?.rubric ?? null,
      };
    }),
  });
});
