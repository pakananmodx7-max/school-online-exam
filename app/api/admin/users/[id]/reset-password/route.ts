import { ApiError } from "@/lib/api/errors";
import { dbError, ok, route } from "@/lib/api/handler";
import { generateTemporaryPassword } from "@/lib/auth/password";
import { requireRole } from "@/lib/auth/session";
import { createAdminClient } from "@/lib/supabase/admin";
import { uuid } from "@/lib/validation/schemas";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (_request, { params }) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const id = uuid.parse((await params).id);

  const { data: target, error } = await supabase.from("profiles").select("id").eq("id", id).maybeSingle();
  if (error) throw dbError(error);
  if (!target) throw new ApiError("NOT_FOUND", "User not found");

  const temporaryPassword = generateTemporaryPassword();
  const { error: authError } = await createAdminClient().auth.admin.updateUserById(id, {
    password: temporaryPassword,
  });
  if (authError) {
    console.error("auth password reset failed", authError.message);
    throw new ApiError("INTERNAL", "Could not reset the password");
  }

  // Forces a change at next sign-in, clears the failed-login counter, writes the audit row.
  const { error: flagError } = await supabase.rpc("admin_password_was_reset", { p_user_id: id });
  if (flagError) throw dbError(flagError);

  return ok({ temporary_password: temporaryPassword });
});
