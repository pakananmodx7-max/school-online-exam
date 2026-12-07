import { ok, route } from "@/lib/api/handler";
import { createUserClient } from "@/lib/supabase/user";

export const POST = route(async () => {
  const supabase = await createUserClient();
  await supabase.auth.signOut({ scope: "local" });
  return ok({ signed_out: true });
});
