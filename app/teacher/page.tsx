import Link from "next/link";
import { LinkButton } from "@/components/ui/button";
import { Card, PageHeader, StatTile } from "@/components/ui/layout";
import { EmptyState } from "@/components/ui/states";
import { ExamStatusBadge } from "@/components/teacher/exams/status-badge";
import { requirePageRole } from "@/lib/auth/session";
import { EXAM_STATUS, formatDateTime } from "@/lib/exams/labels";
import type { ExamStatus } from "@/lib/exams/types";

type Row = { id: string; title: string; status: ExamStatus; opens_at: string | null; closes_at: string | null; updated_at: string };

const nowMs = () => Date.now();

export default async function TeacherHome() {
  const { supabase, profile } = await requirePageRole(["teacher", "academic_admin"]);
  const { data, error } = await supabase
    .from("exams")
    .select("id, title, status, opens_at, closes_at, updated_at")
    .eq("created_by", profile.id)
    .neq("status", "archived")
    .order("updated_at", { ascending: false })
    .limit(1000);
  const exams = (data ?? []) as Row[];
  const count = (s: ExamStatus) => exams.filter((e) => e.status === s).length;
  const returned = exams.filter((e) => e.status === "returned");
  const drafts = exams.filter((e) => e.status === "draft");
  const todo = [...returned, ...drafts].slice(0, 8);
  const now = nowMs();
  const upcoming = exams
    .filter((e) => e.status === "approved" && e.closes_at && new Date(e.closes_at).getTime() > now)
    .sort((a, b) => (a.opens_at ?? "").localeCompare(b.opens_at ?? ""))
    .slice(0, 5);

  const actions = (
    <>
      <LinkButton href="/teacher/exams/new" icon="plus">
        สร้างข้อสอบใหม่
      </LinkButton>
      <LinkButton href="/teacher/questions/import" variant="secondary" icon="upload">
        นำเข้าข้อสอบ
      </LinkButton>
    </>
  );

  return (
    <>
      <PageHeader title="ภาพรวมของครู" description={`สวัสดี ${profile.fullName}`} actions={actions} />
      {error ? (
        <p role="alert" className="mb-4 rounded-lg border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-800">
          โหลดข้อมูลข้อสอบไม่สำเร็จ กรุณาโหลดหน้าใหม่
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile label={EXAM_STATUS.draft.label} value={count("draft")} icon="clipboard" tone="brand" />
        <StatTile label={EXAM_STATUS.pending_approval.label} value={count("pending_approval")} icon="history" tone="pending" />
        <StatTile label={EXAM_STATUS.returned.label} value={count("returned")} icon="alert" tone="danger" />
        <StatTile label={EXAM_STATUS.approved.label} value={count("approved")} icon="check" tone="success" />
      </div>

      {exams.length === 0 && !error ? (
        <div className="mt-6">
          <EmptyState
            icon="clipboard"
            title="ยังไม่มีข้อสอบ"
            description="กดปุ่ม “สร้างข้อสอบใหม่” เพื่อเริ่ม หรือนำเข้าข้อสอบจากไฟล์ Word"
          />
        </div>
      ) : (
        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <Card title="ข้อสอบที่ต้องดำเนินการ" description="ข้อสอบที่ถูกส่งกลับและฉบับร่างที่ยังไม่ได้ส่ง">
            {todo.length === 0 ? (
              <p className="text-sm text-ink-muted">ไม่มีข้อสอบที่ต้องดำเนินการ</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {todo.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <Link href={`/teacher/exams/${e.id}`} className="min-w-0 break-words font-medium text-brand-700 hover:underline">
                      {e.title}
                    </Link>
                    <ExamStatusBadge status={e.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="ข้อสอบที่อนุมัติแล้วและกำลังจะถึง">
            {upcoming.length === 0 ? (
              <p className="text-sm text-ink-muted">ยังไม่มีข้อสอบที่อนุมัติแล้วและยังไม่ปิดสอบ</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {upcoming.map((e) => (
                  <li key={e.id} className="py-2.5">
                    <Link href={`/teacher/exams/${e.id}`} className="break-words font-medium text-brand-700 hover:underline">
                      {e.title}
                    </Link>
                    <p className="text-sm text-ink-muted">เปิดสอบ {formatDateTime(e.opens_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
