import { headers } from "next/headers";
import { ApiError } from "@/lib/api/errors";
import { ok, parseJson, route } from "@/lib/api/handler";
import { identifierToEmail } from "@/lib/auth/identifier";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";
import { clientIp, createUserClient } from "@/lib/supabase/user";
import { loginSchema } from "@/lib/validation/schemas";

// One message for every failure, so the form does not reveal which accounts exist.
const invalid = () => new ApiError("INVALID_CREDENTIALS", "Incorrect sign-in name or password");

export const POST = route(async (request) => {
  const body = await parseJson(request, loginSchema);
  const identifier = body.identifier.trim().toLowerCase();
  const service = createAdminClient();
  // A student code and its e-mail form are the same account: count them as one.
  const email = identifierToEmail(identifier, env.studentEmailDomain);

  // Counts and records in one step; the attempt stays a failure until proven otherwise.
  const { data: attemptId, error: guardError } = await service.rpc("svc_login_begin", {
    p_identifier: email ?? identifier,
    p_ip: clientIp(await headers()) || null,
  });
  if (guardError) throw new ApiError("INTERNAL", "Unexpected error");
  if (attemptId === null) {
    throw new ApiError("RATE_LIMITED", "Too many failed attempts. Try again in a few minutes.");
  }
  const finish = (success: boolean, userId?: string) =>
    service.rpc("svc_login_finish", { p_attempt_id: attemptId, p_success: success, p_user_id: userId ?? null });

  if (!email) {
    await finish(false);
    throw invalid();
  }

  const supabase = await createUserClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: body.password,
    // Verified by Supabase Auth (Turnstile) on hosted projects.
    options: body.turnstile_token ? { captchaToken: body.turnstile_token } : undefined,
  });
  if (error || !data.user) {
    await finish(false);
    throw invalid();
  }

  const { data: profile } = await supabase.rpc("current_profile");
  if (!profile || profile.length === 0) {
    await supabase.auth.signOut({ scope: "local" });
    await finish(false);
    throw invalid();
  }

  await finish(true, data.user.id);
  return ok({
    role: profile[0].role,
    full_name: profile[0].full_name,
    must_change_password: profile[0].must_change_password,
  });
});
