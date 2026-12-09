import "server-only";
import ExcelJS from "exceljs";
import { rosterRowSchema, type RosterRow } from "@/lib/validation/schemas";

export const ROSTER_MAX_BYTES = 5 * 1024 * 1024;
export const ROSTER_MAX_ROWS = 2000;

type RequiredColumn = "student_code" | "full_name" | "classroom" | "grade_level";
const SEAT_ALIASES = ["seat_no", "seatno", "seat", "no", "เลขที่"];
const HEADER_ALIASES: Record<RequiredColumn, string[]> = {
  student_code: ["student_code", "studentcode", "รหัสนักเรียน", "เลขประจำตัว", "เลขประจำตัวนักเรียน"],
  full_name: ["full_name", "fullname", "name", "ชื่อ-นามสกุล", "ชื่อนามสกุล", "ชื่อ-สกุล", "ชื่อ"],
  classroom: ["classroom", "class", "room", "ห้อง", "ห้องเรียน"],
  grade_level: ["grade_level", "gradelevel", "grade", "ระดับชั้น", "ชั้น"],
};

export type RosterRowError = { row: number; field: string; message: string };
export type RosterParseResult = {
  rows: RosterRow[];
  errors: RosterRowError[];
  total_rows: number;
};

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    if (value instanceof Date) return value.toISOString();
    if ("richText" in value) return value.richText.map((p) => p.text).join("");
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if ("text" in value) return String(value.text);
    return "";
  }
  return String(value);
}

const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, "");

/** Parses the first worksheet of an .xlsx roster and validates every row. */
export async function parseRoster(buffer: ArrayBuffer): Promise<RosterParseResult> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return { rows: [], errors: [{ row: 0, field: "file", message: "No worksheet found" }], total_rows: 0 };

  const columns: Partial<Record<RequiredColumn, number>> = {};
  let seatColumn: number | undefined;
  sheet.getRow(1).eachCell((cell, col) => {
    const header = normalize(cellText(cell.value));
    if (seatColumn === undefined && SEAT_ALIASES.some((a) => normalize(a) === header)) seatColumn = col;
    for (const key of Object.keys(HEADER_ALIASES) as RequiredColumn[]) {
      if (columns[key] === undefined && HEADER_ALIASES[key].some((a) => normalize(a) === header)) {
        columns[key] = col;
      }
    }
  });

  const missing = (Object.keys(HEADER_ALIASES) as RequiredColumn[]).filter((k) => columns[k] === undefined);
  if (missing.length > 0) {
    return {
      rows: [],
      errors: missing.map((field) => ({ row: 1, field, message: `Missing column "${field}"` })),
      total_rows: 0,
    };
  }

  const rows: RosterRow[] = [];
  const errors: RosterRowError[] = [];
  const seen = new Map<string, number>();
  const seats = new Map<string, number>(); // "classroom|seat" → first row
  let total = 0;

  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const raw = {
      student_code: cellText(row.getCell(columns.student_code!).value).trim(),
      full_name: cellText(row.getCell(columns.full_name!).value).trim(),
      classroom: cellText(row.getCell(columns.classroom!).value).trim(),
      grade_level: cellText(row.getCell(columns.grade_level!).value).trim(),
    };
    if (!raw.student_code && !raw.full_name && !raw.classroom && !raw.grade_level) continue;
    const seatText = seatColumn === undefined ? "" : cellText(row.getCell(seatColumn).value).trim();
    const seat = seatText === "" ? null : /^\d{1,3}$/.test(seatText) ? Number(seatText) : NaN;

    total++;
    if (total > ROSTER_MAX_ROWS) {
      errors.push({ row: r, field: "file", message: `More than ${ROSTER_MAX_ROWS} rows` });
      break;
    }

    if (Number.isNaN(seat) || seat === 0) {
      errors.push({ row: r, field: "seat_no", message: "Seat number must be a whole number from 1 to 999" });
      continue;
    }
    const parsed = rosterRowSchema.safeParse({ ...raw, seat_no: seat });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        errors.push({ row: r, field: String(issue.path[0] ?? "row"), message: issue.message });
      }
      continue;
    }

    const key = parsed.data.student_code.toLowerCase();
    const first = seen.get(key);
    if (first !== undefined) {
      errors.push({ row: r, field: "student_code", message: `Duplicate of row ${first}` });
      continue;
    }
    if (parsed.data.seat_no != null) {
      const seatKey = `${parsed.data.classroom}|${parsed.data.seat_no}`;
      const taken = seats.get(seatKey);
      if (taken !== undefined) {
        errors.push({ row: r, field: "seat_no", message: `Seat number already used in this classroom (row ${taken})` });
        continue;
      }
      seats.set(seatKey, r);
    }
    seen.set(key, r);
    rows.push(parsed.data);
  }

  return { rows, errors, total_rows: total };
}

export async function rosterTemplate(): Promise<ArrayBuffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("students");
  sheet.columns = [
    { header: "student_code", key: "student_code", width: 16 },
    { header: "full_name", key: "full_name", width: 32 },
    { header: "classroom", key: "classroom", width: 12 },
    { header: "grade_level", key: "grade_level", width: 12 },
    { header: "seat_no", key: "seat_no", width: 10 },
  ];
  sheet.getColumn(1).numFmt = "@"; // keep leading zeros
  sheet.addRow({ student_code: "65001", full_name: "ตัวอย่าง นักเรียน", classroom: "ม.4/1", grade_level: "ม.4", seat_no: 1 });
  sheet.getRow(1).font = { bold: true };
  return (await workbook.xlsx.writeBuffer()) as ArrayBuffer;
}
