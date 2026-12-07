import type { ExamListItem } from "@/lib/exams/types";

export type TimeState = { label: string; tone: "neutral" | "success" };

/** State of an approved exam computed from its open/close times. */
export function timeState(exam: Pick<ExamListItem, "opens_at" | "closes_at">, now: number): TimeState {
  const opens = exam.opens_at ? new Date(exam.opens_at).getTime() : null;
  const closes = exam.closes_at ? new Date(exam.closes_at).getTime() : null;
  if (opens !== null && now < opens) return { label: "ยังไม่ถึงเวลา", tone: "neutral" };
  if (closes !== null && now >= closes) return { label: "หมดเวลาแล้ว", tone: "neutral" };
  return { label: "กำลังเปิดสอบ", tone: "success" };
}

const dateOnly = new Intl.DateTimeFormat("th-TH", { dateStyle: "full", timeZone: "Asia/Bangkok" });
export const formatDay = (iso: string | null) => (iso ? dateOnly.format(new Date(iso)) : "ยังไม่กำหนดวัน");

/** Day key in Bangkok time, YYYY-MM-DD. */
export const dayKey = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10) : "none";

export function windowText(
  exam: Pick<ExamListItem, "opens_at" | "closes_at">,
  format: (iso: string | null) => string,
): string {
  if (!exam.opens_at && !exam.closes_at) return "ยังไม่กำหนด";
  return `${format(exam.opens_at)} – ${format(exam.closes_at)}`;
}

/** EXAM_STATUS uses the tone name "brand"; Badge calls the same colour "info". */
export const badgeTone = (tone: "neutral" | "brand" | "success" | "pending" | "danger") => (tone === "brand" ? "info" : tone);
