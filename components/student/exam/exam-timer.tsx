import { formatRemaining } from "./use-exam-clock";

/** Big countdown with tabular digits: orange in the last 5 minutes, red in the last minute. */
export function ExamTimer({ remainingMs, className = "" }: { remainingMs: number | null; className?: string }) {
  const tone =
    remainingMs === null
      ? "text-ink"
      : remainingMs <= 60_000
        ? "text-danger-700"
        : remainingMs <= 300_000
          ? "text-pending-800"
          : "text-ink";
  return (
    <div
      role="timer"
      aria-label="เวลาที่เหลือ"
      className={`shrink-0 whitespace-nowrap font-mono text-2xl font-semibold tabular-nums sm:text-3xl ${tone} ${className}`}
    >
      {remainingMs === null ? "--:--:--" : formatRemaining(remainingMs)}
    </div>
  );
}
