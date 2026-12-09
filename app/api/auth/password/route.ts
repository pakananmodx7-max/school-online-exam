import { createClient } from "@supabase/supabase-js";
import { headers } from "next/headers";
import { ApiError } from "@/lib/api/errors";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp } from "@/lib/supabase/user";
import { changePasswordSchema } from "@/lib/validation/schemas";

export const POST = route(async (request) => {
  const { profile, supabase } = await requireRole("any", { allowPasswordChangePending: true });
  const body = await parseJson(request, changePasswordSchema);

  if (body.current_password === body.new_password) {
    throw new ApiError("VALIDATION_ERROR", "The new password must differ from the current one");
  }

  // Re-check the current password with a throwaway client (no cookies), so a
  // stolen session alone cannot change the password.
  const verifier = createClient(env.supabaseUrl, env.supabasePublishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  // Guessing the current password here is limited exactly like guessing it at sign-in.
  const service = createAdminClient();
  const { data: attemptId, error: guardError } = await service.rpc("svc_login_begin", {
    p_identifier: profile.email,
    p_ip: clientIp(await headers()) || null,
  });
  if (guardError) throw new ApiError("INTERNAL", "Unexpected error");
  if (attemptId === null) {
    throw new ApiError("RATE_LIMITED", "Too many failed attempts. Try again in a few minutes.");
  }
  const { error: verifyError } = await verifier.auth.signInWithPassword({
    email: profile.email,
    password: body.current_password,
  });
  await service.rpc("svc_login_finish", {
    p_attempt_id: attemptId, p_success: !verifyError, p_user_id: profile.id, p_kind: "password_check",
  });
  if (verifyError) throw new ApiError("INVALID_CREDENTIALS", "The current password is incorrect");
  await verifier.auth.signOut({ scope: "local" });

  const { error: updateError } = await supabase.auth.updateUser({ password: body.new_password });
  if (updateError) {
    throw new ApiError("VALIDATION_ERROR", "The new password was not accepted");
  }

  const { error: flagError } = await service.rpc("svc_password_changed", { p_user_id: profile.id });
  if (flagError) throw new ApiError("INTERNAL", "Unexpected error");

  // New access token, so the must_change_password claim is cleared at once.
  await supabase.auth.refreshSession();
  return ok({ changed: true });
});
