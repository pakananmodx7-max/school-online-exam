import type { NextRequest } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { updateUserSchema, uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (request: NextRequest, { params }) => {
  const { supabase, profile } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);
  const body = await parseJson(request, updateUserSchema);

  if (id === profile.id && (body.is_active === false || (body.role && body.role !== "academic_admin"))) {
    throw new ApiError("VALIDATION_ERROR", "You cannot deactivate or demote your own account");
  }

  // Runs as the admin under RLS; the database also refuses to remove the last
  // admin or to change a student's role.
  const { data, error } = await supabase
    .from("profiles")
    .update(body)
    .eq("id", id)
    .select("id, role, full_name, is_active")
    .maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw new ApiError("NOT_FOUND", "User not found");

  if (body.is_active !== undefined) {
    // Database checks already deny a deactivated profile immediately. Banning
    // in Auth additionally stops sign-in and token refresh.
    const { error: banError } = await createAdminClient().auth.admin.updateUserById(id, {
      ban_duration: body.is_active ? "none" : "876000h",
    });
    if (banError) console.error("auth ban update failed", banError.message);
  }

  return ok(data);
});
