import type { Tone } from "@/components/ui/badge";
import type { GradingState } from "@/lib/exams/types";

/** Up to 2 decimals, no trailing zeros: 3 -> "3", 3.5 -> "3.5". */
export function fmt(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return String(Number(n.toFixed(2)));
}

export const GRADING_LABEL: Record<GradingState, { label: string; tone: Tone }> = {
  pending: { label: "รอตรวจ", tone: "pending" },
  partial: { label: "ตรวจบางส่วน", tone: "pending" },
  done: { label: "ตรวจครบ", tone: "success" },
  nothing_to_grade: { label: "ไม่มีข้อที่ต้องตรวจ", tone: "neutral" },
  not_submitted: { label: "ยังไม่ส่ง", tone: "neutral" },
};

export function needsGrading(g: GradingState): boolean {
  return g === "pending" || g === "partial";
}
