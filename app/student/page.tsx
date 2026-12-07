import { requirePageRole } from "@/lib/auth/session";

export default async function StudentHome() {
  const { profile, supabase } = await requirePageRole(["student"]);
  const { data } = await supabase.from("classroom_students").select("classrooms(name, academic_year)");
  const classrooms = (data || [])
    .map((r) => r.classrooms as unknown as { name: string; academic_year: number } | null)
    .filter((c): c is { name: string; academic_year: number } => Boolean(c));

  return (
    <div>
      <h1 className="text-2xl font-semibold">การสอบของฉัน</h1>
      <p className="mt-2 text-sm text-slate-700">
        รหัสนักเรียน {profile.studentCode}
        {classrooms.length > 0 ? ` · ห้อง ${classrooms.map((c) => c.name).join(", ")}` : ""}
      </p>
      <p className="mt-4 text-sm text-slate-600">ยังไม่มีรายการสอบ</p>
    </div>
  );
}
