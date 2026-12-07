import { LinkButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { formatClock } from "./exam-top-bar";

export function FinishedScreen({ submittedAt, timedOut }: { submittedAt: string | null; timedOut: boolean }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-success-50 p-4">
      <section aria-label="ส่งข้อสอบแล้ว" className="w-full max-w-lg rounded-2xl border border-success-200 bg-surface p-5 text-center shadow-lg sm:p-8">
        <Icon name="check" className="mx-auto size-10 rounded-full bg-success-200 p-2 text-success-800" />
        <h1 className="mt-3 text-2xl font-semibold text-ink">ส่งข้อสอบเรียบร้อยแล้ว</h1>
        {timedOut ? <p className="mt-2 text-base text-ink">หมดเวลา ระบบส่งข้อสอบให้แล้ว</p> : null}
        {submittedAt ? <p className="mt-1 text-base text-ink-muted">เวลาที่ส่ง {formatClock(submittedAt)} น.</p> : null}
        <LinkButton href="/student" size="lg" className="mt-6 w-full sm:w-auto">
          กลับหน้าตารางสอบ
        </LinkButton>
      </section>
    </main>
  );
}
