import "server-only";
import ExcelJS from "exceljs";
import type { AttemptReportStatus, ExamScoreReport, StudentScoreReport, SubjectScoreReport } from "./types";

/**
 * Report files. A file holds exactly what the report screen shows: names,
 * codes, statuses and points. Questions, options, answers, keys, rubrics and
 * model answers are never read to build it.
 */

export type Cell = string | number | null;
export type Table = { sheet: string; title: string[]; header: string[]; rows: Cell[][] };
export type ExportFormat = "csv" | "xlsx";

/**
 * A spreadsheet program treats a text cell that starts with = + - @ (or a tab
 * or carriage return) as a formula. Names and titles are typed by people, so
 * such a cell is prefixed with an apostrophe and stays text.
 */
export function safeText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

const STATUS_TH: Record<AttemptReportStatus, string> = {
  not_started: "ยังไม่เข้าสอบ",
  in_progress: "กำลังสอบ",
  locked: "ถูกล็อก",
  suspended: "ถูกระงับ",
  submitted: "ส่งแล้ว",
  cancelled: "ยกเลิก",
};
const statusText = (status: AttemptReportStatus, examOver: boolean) =>
  status === "not_started" && examOver ? "ขาดสอบ" : STATUS_TH[status] ?? status;
const kind = (isFinal: boolean | null, status: AttemptReportStatus) =>
  status !== "submitted" ? "" : isFinal ? "คะแนนสุดท้าย" : "คะแนนชั่วคราว";
const when = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("th-TH", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Bangkok" }).format(new Date(iso)) : "";

export function examReportTable(r: ExamScoreReport): Table {
  const s = r.summary;
  return {
    sheet: "คะแนนรายบุคคล",
    title: [
      `รายงานคะแนน: ${r.exam.title}`,
      `รายวิชา: ${r.exam.subject_code} ${r.exam.subject_name}`,
      `คะแนนเต็ม ${r.exam.total_points} (ปรนัย ${r.exam.auto_points} อัตนัย ${r.exam.essay_points})`,
      `นักเรียน ${s.assigned} คน เข้าสอบ ${s.attended} ${r.exam.exam_over ? "ขาดสอบ" : "ยังไม่เข้าสอบ"} ${s.absent} ส่งแล้ว ${s.submitted}`,
      `คะแนนเฉลี่ย ${s.average ?? "-"} สูงสุด ${s.highest ?? "-"} ต่ำสุด ${s.lowest ?? "-"} (คะแนนชั่วคราว ${s.provisional_count} คน)`,
    ],
    header: ["ห้อง", "เลขที่", "รหัสนักเรียน", "ชื่อ-นามสกุล", "สถานะ", "คะแนนปรนัย", "คะแนนอัตนัย", "คะแนนรวม", "คะแนนเต็ม", "ประเภทคะแนน", "ส่งเมื่อ"],
    rows: r.students.map((x) => [
      x.classroom, x.seat_no, x.student_code, x.full_name, statusText(x.status, r.exam.exam_over),
      x.auto_score, x.essay_score, x.score, r.exam.total_points, kind(x.is_final, x.status), when(x.submitted_at),
    ]),
  };
}

export function examClassroomTable(r: ExamScoreReport): Table {
  return {
    sheet: "สรุปรายห้อง",
    title: [`สรุปรายห้อง: ${r.exam.title}`],
    header: ["ห้อง", "นักเรียน", "เข้าสอบ", r.exam.exam_over ? "ขาดสอบ" : "ยังไม่เข้าสอบ", "ส่งแล้ว", "คะแนนสุดท้าย (คน)", "คะแนนชั่วคราว (คน)", "เฉลี่ย", "สูงสุด", "ต่ำสุด", "เฉลี่ยปรนัย", "เฉลี่ยอัตนัย"],
    rows: [...r.classrooms, { classroom: "รวมทุกห้อง", ...r.summary }].map((c) => [
      c.classroom, c.assigned, c.attended, c.absent, c.submitted, c.final_count, c.provisional_count,
      c.average, c.highest, c.lowest, c.auto_average, c.essay_average,
    ]),
  };
}

export function subjectReportTable(r: SubjectScoreReport): Table {
  return {
    sheet: "รายวิชา",
    title: [`รายงานรายวิชา: ${r.subject.code} ${r.subject.name}`, `ข้อสอบ ${r.totals.exams} ชุด`],
    header: ["ข้อสอบ", "เปิดสอบ", "คะแนนเต็ม", "นักเรียน", "เข้าสอบ", "ขาดสอบ/ยังไม่เข้าสอบ", "ส่งแล้ว", "คะแนนสุดท้าย (คน)", "คะแนนชั่วคราว (คน)", "เฉลี่ย", "สูงสุด", "ต่ำสุด", "เฉลี่ยปรนัย", "เฉลี่ยอัตนัย"],
    rows: r.exams.map((e) => [
      e.title, when(e.opens_at), e.total_points, e.assigned, e.attended, e.absent, e.submitted, e.final_count, e.provisional_count,
      e.average, e.highest, e.lowest, e.auto_average, e.essay_average,
    ]),
  };
}

export function studentReportTable(r: StudentScoreReport): Table {
  const room = r.student.classrooms[0];
  return {
    sheet: "รายบุคคล",
    title: [
      `รายงานคะแนนรายบุคคล: ${r.student.full_name}`,
      `รหัสนักเรียน ${r.student.student_code}${room ? ` ห้อง ${room.classroom} เลขที่ ${room.seat_no ?? "-"}` : ""}`,
    ],
    header: ["รายวิชา", "ข้อสอบ", "เปิดสอบ", "สถานะ", "คะแนนปรนัย", "คะแนนอัตนัย", "คะแนนรวม", "คะแนนเต็ม", "ประเภทคะแนน", "ส่งเมื่อ"],
    rows: r.exams.map((e) => [
      `${e.subject_code} ${e.subject_name}`, e.title, when(e.opens_at), statusText(e.attempt_status, e.exam_over),
      e.auto_score, e.essay_score, e.score, e.total_points, kind(e.is_final, e.attempt_status), when(e.submitted_at),
    ]),
  };
}

const csvCell = (value: Cell) => {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = safeText(value);
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** UTF-8 with a byte-order mark, so Excel opens Thai text correctly. One table per file. */
export function toCsv(table: Table): Uint8Array {
  const lines = [...table.title.map((t) => csvCell(t)), "", table.header.map(csvCell).join(","), ...table.rows.map((r) => r.map(csvCell).join(","))];
  return new TextEncoder().encode("﻿" + lines.join("\r\n") + "\r\n");
}

export async function toXlsx(tables: Table[]): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  for (const table of tables) {
    const sheet = workbook.addWorksheet(table.sheet.slice(0, 31));
    for (const line of table.title) sheet.addRow([safeText(line)]).font = { bold: true };
    sheet.addRow([]);
    sheet.addRow(table.header).font = { bold: true };
    for (const row of table.rows) {
      // Text stays text (never a formula object); numbers stay numbers.
      sheet.addRow(row.map((c) => (typeof c === "string" ? safeText(c) : c)));
    }
    table.header.forEach((h, i) => {
      sheet.getColumn(i + 1).width = Math.min(40, Math.max(12, h.length + 4));
    });
  }
  return new Uint8Array((await workbook.xlsx.writeBuffer()) as ArrayBuffer);
}

/**
 * The file name is plain ASCII on purpose: a Thai name in the header made
 * Chromium fall back to the name "download" with no extension in testing.
 */
export function fileResponse(body: Uint8Array, format: ExportFormat, name: string): Response {
  const ascii = name.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "report";
  return new Response(body as BodyInit, {
    headers: {
      "Content-Type": format === "csv" ? "text/csv; charset=utf-8" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${ascii}.${format}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** `?format=csv|xlsx` → a file; anything else is refused; absent → JSON for the screen. */
export function exportFormat(url: URL): ExportFormat | null | "invalid" {
  const value = url.searchParams.get("format");
  if (value === null) return null;
  return value === "csv" || value === "xlsx" ? value : "invalid";
}
