import { badgeTone } from "@/components/admin/exams/exam-time";
import { LinkButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, PageHeader, StatTile } from "@/components/ui/layout";
import { EmptyState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { auditActionLabel } from "@/lib/admin/audit-labels";
import { requirePageRole } from "@/lib/auth/session";
import { EXAM_STATUS, formatDateTime } from "@/lib/exams/labels";
import Link from "next/link";

type ExamRow = { id: string; title: string; status: keyof typeof EXAM_STATUS; opens_at: string | null; closes_at: string | null };
type AuditRow = { id: number; actor_id: string | null; actor_role: string | null; action: string; created_at: string };

const time = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

export default async function AdminHome() {
  const { supabase, profile } = await requirePageRole(["academic_admin"]);

  const countProfiles = async (filters: Record<string, string | boolean>) => {
    let query = supabase.from("profiles").select("id", { count: "exact", head: true });
    for (const [column, value] of Object.entries(filters)) query = query.eq(column, value);
    return (await query).count ?? 0;
  };
  const countTable = async (table: string) =>
    (await supabase.from(table).select("id", { count: "exact", head: true })).count ?? 0;

  const nowIso = new Date().toISOString();
  const [students, teachers, classrooms, subjects, temporary, inactive, audit, pendingExams, upcomingExams] = await Promise.all([
    countProfiles({ role: "student", is_active: true }),
    countProfiles({ role: "teacher", is_active: true }),
    countTable("classrooms"),
    countTable("subjects"),
    countProfiles({ must_change_password: true, is_active: true }),
    countProfiles({ is_active: false }),
    supabase
      .from("audit_logs")
      .select("id, actor_id, actor_role, action, created_at")
      .not("action", "in", "(auth.login,auth.login_failed)")
      .order("id", { ascending: false })
      .limit(8),
    supabase
      .from("exams")
      .select("id, title, status, opens_at, closes_at", { count: "exact" })
      .eq("status", "pending_approval")
      .order("updated_at", { ascending: true })
      .limit(5),
    supabase
      .from("exams")
      .select("id, title, status, opens_at, closes_at")
      .eq("status", "approved")
      .gte("closes_at", nowIso)
      .order("opens_at", { ascending: true })
      .limit(5),
  ]);
  const pendingCount = pendingExams.count ?? 0;
  const pendingList = (pendingExams.data ?? []) as ExamRow[];
  const upcomingList = (upcomingExams.data ?? []) as ExamRow[];

  const rows = (audit.data ?? []) as AuditRow[];
  const actorIds = [...new Set(rows.map((r) => r.actor_id).filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  if (actorIds.length > 0) {
    const { data } = await supabase.from("profiles").select("id, full_name").in("id", actorIds);
    for (const p of data ?? []) names.set(p.id, p.full_name);
  }

  return (
    <>
      <PageHeader
        title="ภาพรวมระบบ"
        description={`สวัสดี ${profile.fullName}`}
        actions={
          <>
            <LinkButton href="/admin/users/import" icon="upload">
              นำเข้ารายชื่อนักเรียน
            </LinkButton>
            <LinkButton href="/admin/users" variant="secondary" icon="users">
              จัดการผู้ใช้
            </LinkButton>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label="นักเรียนที่ใช้งานอยู่" value={students} icon="users" />
        <StatTile label="ครูที่ใช้งานอยู่" value={teachers} icon="clipboard" />
        <StatTile label="ห้องเรียน" value={classrooms} icon="classroom" />
        <StatTile label="รายวิชา" value={subjects} icon="book" />
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <StatTile
          label="บัญชีที่ยังใช้รหัสผ่านชั่วคราว"
          value={temporary}
          icon="key"
          tone={temporary > 0 ? "pending" : "success"}
          note={temporary > 0 ? "ผู้ใช้กลุ่มนี้ยังไม่เคยเข้าสู่ระบบและตั้งรหัสผ่านเอง" : "ทุกบัญชีตั้งรหัสผ่านเองแล้ว"}
        />
        <StatTile
          label="บัญชีที่ถูกระงับ"
          value={inactive}
          icon="shield"
          tone={inactive > 0 ? "danger" : "success"}
          note={inactive > 0 ? "เข้าสู่ระบบไม่ได้จนกว่าจะเปิดใช้งานอีกครั้ง" : "ไม่มีบัญชีที่ถูกระงับ"}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Link href="/admin/exams" className="block rounded-xl focus-visible:outline-2">
          <StatTile
            label="ข้อสอบรออนุมัติ"
            value={pendingCount}
            icon="clipboard"
            tone={pendingCount > 0 ? "pending" : "success"}
            note={pendingCount > 0 ? "คลิกเพื่อตรวจและพิจารณา" : "ไม่มีข้อสอบรออนุมัติ"}
          />
        </Link>
        <Card
          title="สอบวันนี้ / ที่กำลังจะถึง"
          actions={<LinkButton href="/admin/exams" variant="ghost" size="sm">ดูตารางสอบ</LinkButton>}
        >
          {upcomingList.length === 0 ? (
            <EmptyState icon="calendar" title="ยังไม่มีการสอบที่กำลังจะถึง" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {upcomingList.map((e) => (
                <li key={e.id} className="py-2 first:pt-0 last:pb-0">
                  <Link href={`/admin/exams/${e.id}`} className="font-medium text-brand-700 hover:underline">{e.title}</Link>
                  <p className="text-sm text-ink-muted">{formatDateTime(e.opens_at)} – {formatDateTime(e.closes_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card title="ข้อสอบรออนุมัติ" description="เรียงตามที่ส่งมาก่อน (สูงสุด 5 รายการ)" className="mt-4">
        {pendingList.length === 0 ? (
          <EmptyState icon="check" title="ไม่มีข้อสอบรออนุมัติ" />
        ) : (
          <ul className="divide-y divide-slate-100">
            {pendingList.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <Link href={`/admin/exams/${e.id}`} className="break-words font-medium text-brand-700 hover:underline">{e.title}</Link>
                  <p className="text-sm text-ink-muted">กำหนดสอบ {formatDateTime(e.opens_at)}</p>
                </div>
                <Badge tone={badgeTone(EXAM_STATUS[e.status].tone)}>{EXAM_STATUS[e.status].label}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="ความเคลื่อนไหวล่าสุด" description="การเปลี่ยนแปลงข้อมูลที่บันทึกไว้ในประวัติการใช้งาน" className="mt-6">
        {rows.length === 0 ? (
          <EmptyState icon="history" title="ยังไม่มีความเคลื่อนไหว" />
        ) : (
          <div className={tableWrap}>
            <table className={tableCls}>
              <caption className="sr-only">ความเคลื่อนไหวล่าสุด</caption>
              <thead className={theadCls}>
                <tr>
                  <th scope="col" className={thCls}>เวลา</th>
                  <th scope="col" className={thCls}>ผู้ดำเนินการ</th>
                  <th scope="col" className={thCls}>รายการ</th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td data-label="เวลา" className={`${tdCls} whitespace-nowrap text-ink-muted`}>{time.format(new Date(row.created_at))}</td>
                    <td data-label="ผู้ดำเนินการ" className={tdCls}>{(row.actor_id && names.get(row.actor_id)) || <Badge>ระบบ</Badge>}</td>
                    <td data-label="รายการ" className={tdCls}>{auditActionLabel(row.action)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
