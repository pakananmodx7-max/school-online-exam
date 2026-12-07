import { Badge } from "@/components/ui/badge";
import { Card, PageHeader } from "@/components/ui/layout";
import { EmptyState } from "@/components/ui/states";
import { requirePageRole } from "@/lib/auth/session";

export default async function StudentHome() {
  const { profile, supabase } = await requirePageRole(["student"]);
  const { data } = await supabase.from("classroom_students").select("classrooms(name, academic_year)");
  const classrooms = (data || [])
    .map((r) => r.classrooms as unknown as { name: string; academic_year: number } | null)
    .filter((c): c is { name: string; academic_year: number } => Boolean(c));

  return (
    <>
      <PageHeader title="ตารางสอบของฉัน" />
      <Card>
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-ink-muted">ชื่อ-นามสกุล</dt>
            <dd className="font-medium">{profile.fullName}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-muted">รหัสนักเรียน</dt>
            <dd className="font-medium">{profile.studentCode}</dd>
          </div>
          <div>
            <dt className="text-sm text-ink-muted">ห้องเรียน</dt>
            <dd className="flex flex-wrap gap-1 font-medium">
              {classrooms.length > 0 ? (
                classrooms.map((c) => (
                  <span key={`${c.name}-${c.academic_year}`}>{c.name}</span>
                ))
              ) : (
                <Badge tone="pending">ยังไม่ได้จัดห้อง</Badge>
              )}
            </dd>
          </div>
        </dl>
      </Card>
      <div className="mt-6">
        <EmptyState
          icon="calendar"
          title="ยังไม่มีรายการสอบ"
          description="เมื่อครูกำหนดการสอบให้ห้องของคุณ รายการสอบจะแสดงที่หน้านี้พร้อมวันและเวลา"
        />
      </div>
    </>
  );
}
