import { Icon } from "@/components/ui/icons";
import { ExamTimer } from "./exam-timer";
import type { SaveStatus } from "./use-autosave";

const timeFmt = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Bangkok" });
export const formatClock = (iso: string) => timeFmt.format(new Date(iso));

export function SaveIndicator({ status }: { status: SaveStatus }) {
  const tone = status.kind === "offline" ? "text-pending-800" : status.kind === "saved" ? "text-success-800" : "text-ink-muted";
  const text =
    status.kind === "saving"
      ? "กำลังบันทึก…"
      : status.kind === "saved"
        ? `บันทึกแล้ว ${formatClock(status.at)}`
        : "ออฟไลน์ คำตอบเก็บไว้ในเครื่องและจะส่งเมื่อกลับมาออนไลน์";
  return (
    <p data-testid="save-status" role="status" className={`min-w-0 text-sm font-medium ${tone}`}>
      <span aria-hidden="true" className="mr-1.5 inline-block size-2 rounded-full bg-current align-middle" />
      {text}
    </p>
  );
}

export function ExamTopBar({
  subject,
  title,
  status,
  remainingMs,
  unlocksUsed,
  maxUnlocks,
}: {
  subject: string;
  title: string;
  status: SaveStatus;
  remainingMs: number | null;
  unlocksUsed: number;
  maxUnlocks: number;
}) {
  const exhausted = maxUnlocks > 0 && unlocksUsed >= maxUnlocks;
  const oneLeft = maxUnlocks > 0 && unlocksUsed > 0 && maxUnlocks - unlocksUsed === 1;
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface shadow-xs">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
        <h1 className="min-w-0 flex-1 basis-40 truncate text-base font-semibold text-ink sm:text-lg" title={`${subject} · ${title}`}>
          <span className="text-brand-700">{subject}</span> · {title}
        </h1>
        <ExamTimer remainingMs={remainingMs} className="order-2 sm:order-3" />
        <div className="order-3 min-w-0 basis-full sm:order-2 sm:basis-auto">
          <SaveIndicator status={status} />
        </div>
      </div>
      {exhausted ? (
        <div role="status" className="flex items-start gap-2 border-t border-danger-200 bg-danger-50 px-4 py-2 text-sm font-medium text-danger-800">
          <Icon name="alert" className="mt-0.5 size-5 shrink-0" />
          <p className="min-w-0">ปลดล็อกครบ {maxUnlocks} ครั้งแล้ว หากออกจากหน้าสอบอีก การสอบจะถูกระงับ</p>
        </div>
      ) : oneLeft ? (
        <div role="status" className="flex items-start gap-2 border-t border-pending-200 bg-pending-50 px-4 py-2 text-sm font-medium text-pending-800">
          <Icon name="info" className="mt-0.5 size-5 shrink-0" />
          <p className="min-w-0">เหลือการปลดล็อกอีก 1 ครั้ง</p>
        </div>
      ) : null}
    </header>
  );
}
