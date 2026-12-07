import { ok, route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";

export const GET = route(async () => {
  const { profile } = await requireRole("any", { allowPasswordChangePending: true });
  return ok({
    id: profile.id,
    role: profile.role,
    full_name: profile.fullName,
    student_code: profile.studentCode,
    must_change_password: profile.mustChangePassword,
  });
});
