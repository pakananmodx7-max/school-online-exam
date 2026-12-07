import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { examClassroomsSchema } from "@/lib/validation/exam-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const PUT = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["teacher", "academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, examClassroomsSchema);
  const { data, error } = await supabase.rpc("set_exam_classrooms", { p_exam_id: id, p_classroom_ids: body.classroom_ids });
  if (error) throw dbError(error);
  return ok({ count: data });
});
