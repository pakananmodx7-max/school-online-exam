import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { syncSchema } from "@/lib/validation/attempt-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/** Autosave and heartbeat. Safe to repeat: answers carry a sequence number. */
export const POST = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["student"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, syncSchema);
  const { data, error } = await supabase.rpc("sync_attempt", {
    p_attempt_id: id,
    p_session_id: body.session_id,
    p_answers: body.answers.map((a) => ({ item_id: a.item_id, option_id: a.option_id ?? null, text: a.text ?? null, seq: a.seq })),
  });
  if (error) throw dbError(error);
  return ok(data);
});
