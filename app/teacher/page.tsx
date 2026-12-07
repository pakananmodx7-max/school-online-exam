import { PageHeader, StatTile } from "@/components/ui/layout";
import { EmptyState } from "@/components/ui/states";
import { requirePageRole } from "@/lib/auth/session";

export default async function TeacherHome() {
  const { supabase, profile } = await requirePageRole(["teacher", "academic_admin"]);
  const count = async (table: string) =>
    (await supabase.from(table).select("id", { count: "exact", head: true })).count ?? 0;
  const [classrooms, subjects, students] = await Promise.all([
    count("classrooms"),
    count("subjects"),
    supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "student")
      .eq("is_active", true)
      .then((r) => r.count ?? 0),
  ]);

  return (
    <>
      <PageHeader title="ภาพรวมของครู" description={`สวัสดี ${profile.fullName}`} />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile label="ห้องเรียนในระบบ" value={classrooms} icon="classroom" />
        <StatTile label="รายวิชาในระบบ" value={subjects} icon="book" />
        <StatTile label="นักเรียนที่ใช้งานอยู่" value={students} icon="users" />
      </div>
      <div className="mt-6">
        <EmptyState
          icon="clipboard"
          title="ยังไม่มีข้อสอบ"
          description="คลังข้อสอบ การสร้างข้อสอบ และตารางสอบจะเปิดใช้งานในขั้นถัดไปของการพัฒนาระบบ"
        />
      </div>
    </>
  );
}
