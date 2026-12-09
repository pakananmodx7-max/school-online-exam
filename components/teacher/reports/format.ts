import type { Tone } from "@/components/ui/badge";
import type { AttemptReportStatus } from "@/lib/reports/types";

/** Up to 2 decimals, no trailing zeros; null -> "—". */
export function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return String(Number(n.toFixed(2)));
}

/** "x / total", or "—" when there is no score. */
export function fmtOutOf(n: number | null | undefined, total: number): string {
  return n === null || n === undefined ? "—" : `${fmt(n)} / ${fmt(total)}`;
}

export function statusLabel(status: AttemptReportStatus, examOver: boolean): { label: string; tone: Tone } {
  switch (status) {
    case "not_started":
      return examOver ? { label: "ขาดสอบ", tone: "danger" } : { label: "ยังไม่เข้าสอบ", tone: "neutral" };
    case "in_progress":
      return { label: "กำลังสอบ", tone: "pending" };
    case "locked":
      return { label: "ถูกล็อก", tone: "pending" };
    case "suspended":
      return { label: "ถูกระงับ", tone: "danger" };
    case "submitted":
      return { label: "ส่งแล้ว", tone: "success" };
    case "cancelled":
      return { label: "ยกเลิก", tone: "neutral" };
  }
}

export const absentLabel = (examOver: boolean) => (examOver ? "ขาดสอบ" : "ยังไม่เข้าสอบ");
