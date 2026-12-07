import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

let cached: SupabaseClient | null = null;

/**
 * Service-role client. It bypasses RLS, so it is used only for:
 *   - creating / updating Auth users (roster import, password reset, deactivation)
 *   - the svc_* database functions (login throttling, password-changed flag)
 * Importing this module from anywhere outside lib/ or app/api is blocked by ESLint,
 * and `server-only` makes a client-side import a build error.
 */
export function createAdminClient(): SupabaseClient {
  if (!cached) {
    cached = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return cached;
}
