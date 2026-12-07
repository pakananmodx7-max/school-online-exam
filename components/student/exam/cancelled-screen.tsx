import { LinkButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";

export function CancelledScreen() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">
      <section aria-label="การสอบถูกยกเลิก" className="w-full max-w-lg rounded-2xl border border-line bg-surface p-5 shadow-lg sm:p-8">
        <div className="flex items-start gap-3">
          <Icon name="info" className="mt-1 size-7 shrink-0 text-slate-600" />
          <h1 className="min-w-0 text-2xl font-semibold text-ink">การสอบถูกยกเลิก</h1>
        </div>
        <p className="mt-4 text-base text-ink">การสอบนี้ถูกยกเลิก กรุณาสอบถามครูผู้สอน</p>
        <LinkButton href="/student" size="lg" className="mt-6 w-full sm:w-auto">
          กลับหน้าตารางสอบ
        </LinkButton>
      </section>
    </main>
  );
}
