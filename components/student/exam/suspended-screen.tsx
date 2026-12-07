import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";

export function SuspendedScreen({ reinstated }: { reinstated: boolean }) {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-danger-50 p-4">
      <section aria-label="การสอบถูกระงับ" className="w-full max-w-lg rounded-2xl border border-danger-200 bg-surface p-5 shadow-lg sm:p-8">
        <div className="flex items-start gap-3">
          <Icon name="alert" className="mt-1 size-7 shrink-0 text-danger-700" />
          <h1 className="min-w-0 text-2xl font-semibold text-danger-800">การสอบถูกระงับ</h1>
        </div>
        <div className="mt-4 space-y-1 text-base text-ink">
          <p>คำตอบที่บันทึกไว้ยังอยู่ครบ</p>
          <p className="font-medium">กรุณาติดต่อครูคุมสอบ</p>
        </div>
        {reinstated ? (
          <div role="status" className="mt-4 rounded-lg border border-success-200 bg-success-50 p-3 text-success-800">
            <p>ครูคืนสิทธิ์การสอบให้แล้ว</p>
            <Button size="lg" className="mt-3 w-full" onClick={() => window.location.reload()}>
              กลับเข้าสอบ
            </Button>
          </div>
        ) : null}
      </section>
    </main>
  );
}
