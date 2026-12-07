import "server-only";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { createUserClient } from "@/lib/supabase/user";
import { homeFor, isRole, type Role } from "./roles";

export type SessionProfile = {
  id: string;
  role: Role;
  fullName: string;
  email: string;
  studentCode: string | null;
  mustChangePassword: boolean;
};

export type Session = { profile: SessionProfile; supabase: SupabaseClient };

/**
 * Who is calling, according to the database (not the JWT claim): a deactivated
 * account or a changed role is seen immediately.
 */
export async function getSession(): Promise<Session | null> {
  const supabase = await createUserClient();
  const { data, error } = await supabase.rpc("current_profile");
  if (error || !data || data.length === 0) return null;
  const row = data[0];
  if (!isRole(row.role)) return null;
  return {
    supabase,
    profile: {
      id: row.id,
      role: row.role,
      fullName: row.full_name,
      email: row.email,
      studentCode: row.student_code,
      mustChangePassword: row.must_change_password,
    },
  };
}

type RequireOptions = { allowPasswordChangePending?: boolean };

/** For Route Handlers. Throws 401 / 403. */
export async function requireRole(roles: readonly Role[] | "any", options: RequireOptions = {}): Promise<Session> {
  const session = await getSession();
  if (!session) throw new ApiError("UNAUTHENTICATED", "Sign in required");
  if (roles !== "any" && !roles.includes(session.profile.role)) {
    throw new ApiError("FORBIDDEN", "Not allowed for this role");
  }
  if (session.profile.mustChangePassword && !options.allowPasswordChangePending) {
    throw new ApiError("PASSWORD_CHANGE_REQUIRED", "Change the temporary password first");
  }
  return session;
}

/** For pages and layouts. Redirects instead of throwing. */
export async function requirePageRole(roles: readonly Role[] | "any"): Promise<Session> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.profile.mustChangePassword) redirect("/change-password");
  if (roles !== "any" && !roles.includes(session.profile.role)) {
    redirect(homeFor(session.profile.role));
  }
  return session;
}
