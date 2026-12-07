import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";

export function SessionReplacedScreen() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">
      <section aria-label="เปิดหน้าสอบซ้อน" className="w-full max-w-lg rounded-2xl border border-line bg-surface p-5 shadow-lg sm:p-8">
        <div className="flex items-start gap-3">
          <Icon name="info" className="mt-1 size-7 shrink-0 text-brand-700" />
          <h1 className="min-w-0 text-2xl font-semibold text-ink">หน้านี้ใช้ต่อไม่ได้</h1>
        </div>
        <p className="mt-4 text-base text-ink">มีการเข้าสอบจากหน้าต่างหรืออุปกรณ์อื่น หน้านี้จึงใช้ต่อไม่ได้</p>
        <p className="mt-1 text-base text-ink-muted">คำตอบที่บันทึกไว้ยังอยู่ครบ</p>
        <Button size="lg" className="mt-6 w-full sm:w-auto" onClick={() => window.location.reload()}>
          ใช้หน้านี้สอบต่อ
        </Button>
      </section>
    </main>
  );
}
