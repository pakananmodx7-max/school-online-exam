import type { NextRequest } from "next/server";
import { parseRoster, ROSTER_MAX_BYTES } from "@/lib/admin/roster";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";

/** Dry run: parses and validates the roster. Writes nothing. */
export const POST = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["academic_admin"]);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError("VALIDATION_ERROR", "Expected a multipart form with a file");
  }
  const file = form.get("file");
  if (!(file instanceof File)) throw new ApiError("VALIDATION_ERROR", "File is required");
  if (file.size > ROSTER_MAX_BYTES) throw new ApiError("VALIDATION_ERROR", "File is larger than 5 MB");
  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    throw new ApiError("VALIDATION_ERROR", "Only .xlsx files are accepted");
  }

  let result;
  try {
    result = await parseRoster(await file.arrayBuffer());
  } catch {
    throw new ApiError("VALIDATION_ERROR", "The file could not be read as an Excel workbook");
  }

  // Mark which students already have an account.
  const existing = new Set<string>();
  const codes = result.rows.map((r) => r.student_code);
  for (let i = 0; i < codes.length; i += 200) {
    const { data, error } = await supabase
      .from("profiles")
      .select("student_code")
      .in("student_code", codes.slice(i, i + 200));
    if (error) throw dbError(error);
    for (const row of data || []) if (row.student_code) existing.add(row.student_code.toLowerCase());
  }

  return ok({
    total_rows: result.total_rows,
    valid_rows: result.rows.length,
    errors: result.errors,
    rows: result.rows.map((r) => ({ ...r, exists: existing.has(r.student_code.toLowerCase()) })),
  });
});
