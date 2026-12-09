import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { seatNumbersSchema } from "@/lib/validation/report-schemas";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Sets seat numbers for students of this classroom, all or nothing. Two
 * students cannot hold the same number: `409` with reason `SEAT_DUPLICATE`.
 */
export const PUT = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, seatNumbersSchema);
  const { data, error } = await supabase.rpc("set_seat_numbers", { p_classroom_id: id, p_seats: body.seats });
  if (error) throw dbError(error);
  return ok(data);
});
