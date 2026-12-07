import type { ExamDetail } from "@/lib/exams/types";

export type Check = { key: string; label: string; ok: boolean; hint?: string };

/** Mirror of the server's submit rules, from the saved exam. `now` is ms (0 = unknown yet). */
export function scheduleProblem(
  opens: string | null,
  closes: string | null,
  duration: number | null,
  now: number,
): string | null {
  if (!opens || !closes || !duration) return "ยังไม่ได้กำหนดเวลาเปิดสอบ เวลาปิดสอบ หรือเวลาทำข้อสอบ";
  const o = new Date(opens).getTime();
  const c = new Date(closes).getTime();
  if (!(c > o)) return "เวลาปิดสอบต้องอยู่หลังเวลาเปิดสอบ";
  if (!Number.isInteger(duration) || duration < 1 || duration > 600) return "เวลาทำข้อสอบต้องอยู่ระหว่าง 1–600 นาที";
  if (duration * 60_000 > c - o) return "เวลาทำข้อสอบยาวกว่าช่วงเวลาเปิด–ปิดสอบ";
  if (now && c <= now) return "เวลาปิดสอบผ่านไปแล้ว กรุณากำหนดเวลาใหม่";
  return null;
}

export function archivedCount(exam: ExamDetail): number {
  return exam.items.filter((i) => i.question.is_archived).length;
}

export function checklist(exam: ExamDetail, keyConfirmed: boolean, now: number): Check[] {
  const problem = scheduleProblem(exam.opens_at, exam.closes_at, exam.duration_minutes, now);
  const archived = archivedCount(exam);
  return [
    { key: "title", label: "มีชื่อข้อสอบและรายวิชา", ok: exam.title.trim().length > 0 && Boolean(exam.subject_id) },
    { key: "questions", label: `มีข้อสอบในชุดอย่างน้อย 1 ข้อ (ตอนนี้ ${exam.items.length} ข้อ)`, ok: exam.items.length > 0 },
    {
      key: "archived",
      label: "ไม่มีข้อสอบที่ถูกเก็บเข้าคลังอยู่ในชุด",
      ok: archived === 0,
      hint: archived ? `มี ${archived} ข้อที่ต้องนำออกในขั้นตอน “เลือกข้อสอบ”` : undefined,
    },
    { key: "key", label: "ตรวจเฉลยครบทุกข้อแล้ว", ok: keyConfirmed, hint: keyConfirmed ? undefined : "ติ๊กยืนยันในขั้นตอน “ตรวจเฉลย”" },
    { key: "classrooms", label: `เลือกห้องเรียนที่จะสอบ (ตอนนี้ ${exam.classrooms.length} ห้อง)`, ok: exam.classrooms.length > 0 },
    { key: "schedule", label: "กำหนดเวลาเปิด–ปิดสอบและเวลาทำข้อสอบถูกต้อง", ok: problem === null, hint: problem ?? undefined },
  ];
}

export function stepDone(exam: ExamDetail, keyConfirmed: boolean, now: number): boolean[] {
  const problem = scheduleProblem(exam.opens_at, exam.closes_at, exam.duration_minutes, now);
  const checks = checklist(exam, keyConfirmed, now);
  return [
    exam.title.trim().length > 0 && Boolean(exam.subject_id),
    exam.items.length > 0 && archivedCount(exam) === 0,
    exam.items.length > 0 && keyConfirmed && archivedCount(exam) === 0,
    exam.classrooms.length > 0 && problem === null,
    checks.every((c) => c.ok),
  ];
}
