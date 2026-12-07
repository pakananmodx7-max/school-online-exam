import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { dbError } from "@/lib/api/handler";
import { studentEmail } from "@/lib/auth/identifier";
import { generateTemporaryPassword } from "@/lib/auth/password";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export type NewAccount =
  | { role: "student"; fullName: string; studentCode: string }
  | { role: "teacher" | "academic_admin"; fullName: string; email: string };

export type CreatedAccount = { id: string; email: string; temporaryPassword: string };

/**
 * Creates an Auth user (service role) and its profile (as the calling admin,
 * under RLS, so the audit trigger records who did it).
 *
 * `adminSession` MUST be the Supabase client of a caller already verified as
 * an Academic Admin. Even if it were not, the profile insert would be refused
 * by RLS and the Auth user rolled back; an Auth user without a profile cannot
 * obtain a token (the access-token hook refuses).
 */
export async function createAccount(adminSession: SupabaseClient, account: NewAccount): Promise<CreatedAccount> {
  const email =
    account.role === "student" ? studentEmail(account.studentCode, env.studentEmailDomain) : account.email.toLowerCase();

  const { data: existing, error: lookupError } = await adminSession
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();
  if (lookupError) throw dbError(lookupError);
  if (existing) throw new ApiError("CONFLICT", "An account with this sign-in name already exists");

  const service = createAdminClient();
  const temporaryPassword = generateTemporaryPassword();
  const { data: created, error: createError } = await service.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: true,
  });
  if (createError || !created.user) {
    if (createError?.status === 422 || /already/i.test(createError?.message || "")) {
      throw new ApiError("CONFLICT", "An account with this sign-in name already exists");
    }
    console.error("auth createUser failed", createError?.message);
    throw new ApiError("INTERNAL", "Could not create the account");
  }

  const { error: profileError } = await adminSession.from("profiles").insert({
    id: created.user.id,
    role: account.role,
    full_name: account.fullName,
    email,
    student_code: account.role === "student" ? account.studentCode : null,
  });
  if (profileError) {
    await service.auth.admin.deleteUser(created.user.id);
    throw dbError(profileError);
  }

  return { id: created.user.id, email, temporaryPassword };
}

/**
 * Puts a student in a classroom. A student belongs to one classroom per
 * academic year, so memberships in that year's other classrooms are removed.
 */
export async function setStudentClassroom(
  adminSession: SupabaseClient,
  studentId: string,
  classroom: { id: string; academic_year: number },
) {
  const { data: sameYear, error: listError } = await adminSession
    .from("classroom_students")
    .select("classroom_id, classrooms!inner(academic_year)")
    .eq("student_id", studentId)
    .eq("classrooms.academic_year", classroom.academic_year);
  if (listError) throw dbError(listError);

  const stale = (sameYear || []).map((r) => r.classroom_id).filter((id) => id !== classroom.id);
  if (stale.length > 0) {
    const { error } = await adminSession
      .from("classroom_students")
      .delete()
      .eq("student_id", studentId)
      .in("classroom_id", stale);
    if (error) throw dbError(error);
  }

  const { error } = await adminSession
    .from("classroom_students")
    .upsert({ classroom_id: classroom.id, student_id: studentId }, { onConflict: "classroom_id,student_id", ignoreDuplicates: true });
  if (error) throw dbError(error);
}
