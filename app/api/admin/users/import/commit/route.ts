import type { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAccount, setStudentClassroom } from "@/lib/admin/accounts";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { rosterCommitSchema, type RosterRow } from "@/lib/validation/schemas";

type Classroom = { id: string; academic_year: number };
type RowResult = {
  student_code: string;
  student_id?: string;
  status: "created" | "exists" | "error";
  temporary_password?: string;
  message?: string;
  /** The account is fine but its seat number was not saved (for example the number is taken). */
  seat_error?: "SEAT_DUPLICATE" | "SEAT_NOT_SET";
};

async function ensureClassroom(supabase: SupabaseClient, row: RosterRow, year: number): Promise<Classroom> {
  const find = () =>
    supabase.from("classrooms").select("id, academic_year").eq("name", row.classroom).eq("academic_year", year).maybeSingle();

  const found = await find();
  if (found.error) throw dbError(found.error);
  if (found.data) return found.data;

  const inserted = await supabase
    .from("classrooms")
    .insert({ name: row.classroom, grade_level: row.grade_level, academic_year: year })
    .select("id, academic_year")
    .single();
  if (!inserted.error) return inserted.data;
  if (inserted.error.code !== "23505") throw dbError(inserted.error);

  const again = await find(); // lost a race with a parallel batch
  if (again.error || !again.data) throw dbError(again.error || {});
  return again.data;
}

/**
 * Creates accounts for one batch (max 50 rows) of an already validated roster.
 * The page sends batches one after another. Re-sending a batch is safe:
 * students that already exist are reported as "exists" and only their
 * classroom is updated.
 */
export const POST = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const body = await parseJson(request, rosterCommitSchema);

  const codes = body.rows.map((r) => r.student_code.toLowerCase());
  if (new Set(codes).size !== codes.length) {
    throw new ApiError("VALIDATION_ERROR", "Duplicate student codes in the batch");
  }

  const classrooms = new Map<string, Classroom>();
  for (const row of body.rows) {
    if (!classrooms.has(row.classroom)) {
      classrooms.set(row.classroom, await ensureClassroom(supabase, row, body.academic_year));
    }
  }

  const { data: existingRows, error: existingError } = await supabase
    .from("profiles")
    .select("id, student_code")
    .in("student_code", body.rows.map((r) => r.student_code));
  if (existingError) throw dbError(existingError);
  const existing = new Map((existingRows || []).map((p) => [String(p.student_code).toLowerCase(), p.id as string]));

  const results: RowResult[] = new Array(body.rows.length);
  let next = 0;
  const worker = async () => {
    while (next < body.rows.length) {
      const index = next++;
      const row = body.rows[index];
      const classroom = classrooms.get(row.classroom)!;
      try {
        const existingId = existing.get(row.student_code.toLowerCase());
        if (existingId) {
          await setStudentClassroom(supabase, existingId, classroom);
          results[index] = { student_code: row.student_code, student_id: existingId, status: "exists" };
        } else {
          const created = await createAccount(supabase, {
            role: "student",
            fullName: row.full_name,
            studentCode: row.student_code,
          });
          await setStudentClassroom(supabase, created.id, classroom);
          results[index] = {
            student_code: row.student_code,
            student_id: created.id,
            status: "created",
            temporary_password: created.temporaryPassword,
          };
        }
      } catch (error) {
        results[index] = {
          student_code: row.student_code,
          status: "error",
          message: error instanceof ApiError ? error.message : "Unexpected error",
        };
      }
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));

  // Seat numbers, one call per classroom so that a classroom is renumbered as a
  // whole. A number held by a student outside this batch is refused by the
  // database; the account is kept and the row says why the seat was not set.
  for (const [name, classroom] of classrooms) {
    const seats = body.rows
      .map((row, index) => ({ row, result: results[index] }))
      .filter(({ row, result }) => row.classroom === name && row.seat_no != null && result.status !== "error" && result.student_id);
    if (seats.length === 0) continue;
    const { error } = await supabase.rpc("set_seat_numbers", {
      p_classroom_id: classroom.id,
      p_seats: seats.map(({ row, result }) => ({ student_id: result.student_id, seat_no: row.seat_no })),
    });
    if (error) {
      const duplicate = error.message === "SEAT_DUPLICATE";
      for (const { result } of seats) {
        result.seat_error = duplicate ? "SEAT_DUPLICATE" : "SEAT_NOT_SET";
      }
    }
  }

  return ok({
    results: results.map((r) => ({
      student_code: r.student_code, status: r.status, temporary_password: r.temporary_password, message: r.message, seat_error: r.seat_error,
    })),
  });
});
