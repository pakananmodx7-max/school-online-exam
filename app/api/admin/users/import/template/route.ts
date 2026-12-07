import { rosterTemplate } from "@/lib/admin/roster";
import { route } from "@/lib/api/handler";
import { requireRole } from "@/lib/auth/session";

export const GET = route(async () => {
  await requireRole(["academic_admin"]);
  const file = await rosterTemplate();
  return new Response(file, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="student-roster-template.xlsx"',
      "Cache-Control": "no-store",
    },
  });
});
