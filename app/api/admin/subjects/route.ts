import type { NextRequest } from "next/server";
import { dbError, ok, parseJson, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";
import { subjectSchema } from "@/lib/validation/schemas";

export const GET = route(async () => {
  const { supabase } = await requireRole(["academic_admin"]);
  const { data, error } = await supabase.from("subjects").select("id, code, name, is_active").order("code");
  if (error) throw dbError(error);
  return ok({ items: data || [] });
});

export const POST = route(async (request: NextRequest) => {
  const { supabase } = await requireRole(["academic_admin"]);
  const body = await parseJson(request, subjectSchema);
  const { data, error } = await supabase.from("subjects").insert(body).select("id, code, name, is_active").single();
  if (error) throw dbError(error);
  return ok(data, 201);
});
