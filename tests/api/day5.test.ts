import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { createClassroom, createSubject, json, openExam } from "../helpers/fixtures";
import { Browser, loggedIn } from "../helpers/http";
import { createTestUser, unique, withPg, type TestUser } from "../helpers/supabase";

/** Day 5 through the app's own API: reports and their files, the audit log, seat numbers, sign-in limits. */

let admin: Browser, owner: Browser, proctor: Browser, outsider: Browser, student: Browser;
let adminUser: TestUser, studentUser: TestUser, absentUser: TestUser, proctorUser: TestUser;
let exam: Awaited<ReturnType<typeof openExam>>;
let subjectId: string, classroomId: string, attemptId: string;
const anonymous = new Browser();
const dangerous = '=HYPERLINK("http://evil.example","กดที่นี่")';

const get = async (b: Browser, path: string) => json(await b.request(path));
const put = async (b: Browser, path: string, body: unknown) => json(await b.request(path, { method: "PUT", json: body }));
const post = async (b: Browser, path: string, body: unknown = {}) => json(await b.request(path, { method: "POST", json: body }));
const uuid = () => crypto.randomUUID();

beforeAll(async () => {
  const [a, t, p, o, s, c] = await Promise.all([
    createTestUser("academic_admin"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("teacher"),
    createTestUser("student"), createTestUser("student"),
  ]);
  adminUser = a; studentUser = s; absentUser = c; proctorUser = p;
  [admin, owner, proctor, outsider, student] = await Promise.all([a, t, p, o, s].map((u) => loggedIn(u)));
  subjectId = await createSubject(`วิชา ${unique()}`);
  classroomId = await createClassroom([s, c]);
  exam = await openExam(owner, admin, subjectId, classroomId);
  expect((await put(owner, `/api/teacher/exams/${exam.id}/staff`, { staff: [{ teacher_id: proctorUser.id, duty: "proctor" }] })).status).toBe(200);

  const started = (await post(student, `/api/student/exams/${exam.id}/attempt`)).data;
  attemptId = started.attempt_id;
  const paper = (await json(await student.request(`/api/student/attempts/${attemptId}`, { headers: { "x-exam-session": started.session_id } }))).data;
  const answers = paper.items.map((i: { id: string; type: string; options: { id: string }[] }) =>
    i.type === "mcq" ? { item_id: i.id, option_id: i.options[0].id, seq: 1 } : { item_id: i.id, text: "คำตอบอัตนัยลับของนักเรียน", seq: 1 });
  expect((await post(student, `/api/student/attempts/${attemptId}/sync`, { session_id: started.session_id, answers })).data.ok).toBe(true);
  expect((await post(student, `/api/student/attempts/${attemptId}/submit`, { session_id: started.session_id, idempotency_key: uuid() })).data.status).toBe("submitted");
  // A name that a spreadsheet would run as a formula if it were written as is.
  await withPg((db) => db.query("update public.profiles set full_name = $2 where id = $1", [absentUser.id, dangerous]));
});

describe("seat numbers", () => {
  it("the admin sets them, a repeated number is refused, and the classroom list shows them", async () => {
    const saved = await put(admin, `/api/admin/classrooms/${classroomId}/seats`, { seats: [{ student_id: studentUser.id, seat_no: 2 }, { student_id: absentUser.id, seat_no: 1 }] });
    expect(saved.status).toBe(200);
    const clash = await put(admin, `/api/admin/classrooms/${classroomId}/seats`, { seats: [{ student_id: studentUser.id, seat_no: 1 }] });
    expect(clash.status).toBe(409);
    expect(clash.error.details.reason).toBe("SEAT_DUPLICATE");
    expect((await put(admin, `/api/admin/classrooms/${classroomId}/seats`, { seats: [{ student_id: studentUser.id, seat_no: 0 }] })).status).toBe(400);
    const list = await get(admin, `/api/admin/classrooms/${classroomId}/students`);
    expect(list.data.items.map((i: { id: string; seat_no: number }) => [i.id, i.seat_no])).toEqual([[absentUser.id, 1], [studentUser.id, 2]]);
    expect((await put(owner, `/api/admin/classrooms/${classroomId}/seats`, { seats: [{ student_id: studentUser.id, seat_no: 5 }] })).status).toBe(403);
    expect((await put(student, `/api/admin/classrooms/${classroomId}/seats`, { seats: [{ student_id: studentUser.id, seat_no: 5 }] })).status).toBe(403);
  });

  it("the roster file can carry seat numbers; a repeat inside a classroom is an error in the file", async () => {
    const room = `ม.5/${unique()}`;
    const codes = [unique("S").toUpperCase(), unique("S").toUpperCase(), unique("S").toUpperCase()];
    const file = async (seats: (number | string | null)[]) => {
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet("students");
      sheet.addRow(["รหัสนักเรียน", "ชื่อ-นามสกุล", "ห้อง", "ระดับชั้น", "เลขที่"]);
      codes.forEach((code, i) => sheet.addRow([code, `นักเรียน ${code}`, room, "ม.5", seats[i]]));
      const form = new FormData();
      form.set("file", new File([await workbook.xlsx.writeBuffer()], "roster.xlsx"));
      return form;
    };
    const bad = (await json(await admin.request("/api/admin/users/import/validate", { form: await file([1, 1, "x"]) }))).data;
    expect(bad.valid_rows).toBe(1);
    expect(bad.errors.map((e: { field: string }) => e.field)).toEqual(["seat_no", "seat_no"]);

    const good = (await json(await admin.request("/api/admin/users/import/validate", { form: await file([2, 1, null]) }))).data;
    expect(good.errors).toEqual([]);
    expect(good.rows.map((r: { seat_no: number | null }) => r.seat_no)).toEqual([2, 1, null]);
    const committed = await post(admin, "/api/admin/users/import/commit", { academic_year: 2569, rows: good.rows.map((r: Record<string, unknown>) => ({ ...r, exists: undefined })) });
    expect(committed.status).toBe(200);
    expect(committed.data.results.every((r: { status: string; seat_error?: string }) => r.status === "created" && !r.seat_error)).toBe(true);
    const stored = await withPg(async (db) => (await db.query(
      `select p.student_code, cs.seat_no from public.classroom_students cs join public.profiles p on p.id = cs.student_id
        join public.classrooms c on c.id = cs.classroom_id where c.name = $1 order by p.student_code`, [room])).rows);
    expect(stored).toEqual(codes.map((code, i) => ({ student_code: code, seat_no: [2, 1, null][i] })).sort((x, y) => x.student_code.localeCompare(y.student_code)));

    // Importing again with a number another student already holds keeps the accounts and reports the seat.
    const again = await post(admin, "/api/admin/users/import/commit", {
      academic_year: 2569, rows: [{ student_code: codes[2], full_name: `นักเรียน ${codes[2]}`, classroom: room, grade_level: "ม.5", seat_no: 1 }],
    });
    expect(again.data.results[0]).toMatchObject({ status: "exists", seat_error: "SEAT_DUPLICATE" });
  });
});

describe("score reports and downloads", () => {
  const paths = () => [
    `/api/teacher/reports/exams/${exam.id}`, `/api/teacher/reports/subjects/${subjectId}`, `/api/teacher/reports/students/${studentUser.id}`,
  ];

  it("the three reports and the index", async () => {
    const index = await get(owner, "/api/teacher/reports");
    expect(index.data.exams.map((e: { id: string }) => e.id)).toContain(exam.id);
    expect(index.data.subjects.map((s: { id: string }) => s.id)).toContain(subjectId);

    const report = await get(owner, paths()[0]);
    expect(report.status).toBe(200);
    expect(report.data.summary).toMatchObject({ assigned: 2, attended: 1, absent: 1, submitted: 1, provisional_count: 1 });
    expect(report.data.students.map((s: { seat_no: number }) => s.seat_no)).toEqual([1, 2]);
    expect((await get(owner, paths()[1])).data.exams[0]).toMatchObject({ id: exam.id, assigned: 2 });
    expect((await get(admin, paths()[2])).data.exams[0]).toMatchObject({ id: exam.id, attempt_status: "submitted", is_final: false });
  });

  it("CSV: opens in Excel as Thai text, holds scores only, and neutralises formulas", async () => {
    const response = await owner.request(`${paths()[0]}?format=csv`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="exam-scores-[A-Za-z0-9._-]+\.csv"$/);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("ห้อง,เลขที่,รหัสนักเรียน,ชื่อ-นามสกุล,สถานะ,คะแนนปรนัย,คะแนนอัตนัย,คะแนนรวม");
    expect(text).toContain(studentUser.studentCode!);
    expect(text).toContain("คะแนนชั่วคราว");
    // The dangerous name is there, quoted and prefixed so that it stays text.
    expect(text).toContain(`"'=HYPERLINK(""http://evil.example"",""กดที่นี่"")"`);
    expect(text.split("\r\n").some((line) => /(^|,)[=+\-@]/.test(line))).toBe(false);
    expect(text).not.toMatch(/แนวคำตอบลับ|เกณฑ์ลับ|คำตอบอัตนัยลับ|ตัวเลือก|is_correct|model_answer|rubric/);

    const rooms = new TextDecoder().decode(await (await owner.request(`${paths()[0]}?format=csv&view=classrooms`)).arrayBuffer());
    expect(rooms).toContain("รวมทุกห้อง");
  });

  it("XLSX: two sheets, numbers as numbers, text never as a formula, nothing secret", async () => {
    const response = await owner.request(`${paths()[0]}?format=xlsx`);
    expect(response.headers.get("content-type")).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await response.arrayBuffer());
    expect(workbook.worksheets.map((w) => w.name)).toEqual(["คะแนนรายบุคคล", "สรุปรายห้อง"]);
    const cells: ExcelJS.CellValue[] = [];
    for (const sheet of workbook.worksheets) sheet.eachRow((row) => row.eachCell((cell) => cells.push(cell.value)));
    expect(cells.every((v) => v === null || typeof v === "string" || typeof v === "number")).toBe(true);
    expect(cells).toContain(`'${dangerous}`);
    expect(cells.some((v) => typeof v === "string" && /^[=+\-@]/.test(v))).toBe(false);
    expect(cells).toContain(studentUser.studentCode);
    expect(JSON.stringify(cells)).not.toMatch(/แนวคำตอบลับ|เกณฑ์ลับ|คำตอบอัตนัยลับ|ตัวเลือก/);
    const header = cells.indexOf("คะแนนรวม");
    expect(header).toBeGreaterThan(0);
    expect(cells.filter((v) => typeof v === "number").length).toBeGreaterThan(3);
  });

  it("subject and student files download in both formats; an unknown format is refused", async () => {
    for (const path of paths().slice(1)) {
      for (const format of ["csv", "xlsx"]) {
        const response = await admin.request(`${path}?format=${format}`);
        expect(response.status, `${path} ${format}`).toBe(200);
        expect(response.headers.get("content-disposition")).toContain(`.${format}"`);
        expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(100);
      }
      expect((await admin.request(`${path}?format=pdf`)).status).toBe(400);
    }
  });

  it("each download is in the audit log with who and what", async () => {
    const rows = await withPg(async (db) => (await db.query(
      `select detail ->> 'report' as report, detail ->> 'format' as format, actor_role from public.audit_logs
        where action = 'report.export' and entity_id = any($1) order by id`, [[exam.id, subjectId, studentUser.id]])).rows);
    expect(rows.filter((r) => r.report === "exam").map((r) => r.format)).toEqual(["csv", "csv", "xlsx"]);
    expect(rows.filter((r) => r.report !== "exam")).toHaveLength(4);
  });

  it("who is refused: no session 401, student 403, proctor 403, a teacher outside the exam 404", async () => {
    for (const path of paths()) {
      for (const suffix of ["", "?format=csv", "?format=xlsx"]) {
        expect((await anonymous.request(path + suffix)).status, path).toBe(401);
        expect((await student.request(path + suffix)).status, path).toBe(403);
      }
    }
    expect((await student.request("/api/teacher/reports")).status).toBe(403);
    expect((await proctor.request(`${paths()[0]}?format=csv`)).status).toBe(403);
    expect((await outsider.request(`${paths()[0]}?format=xlsx`)).status).toBe(404);
    expect((await outsider.request(paths()[2])).status).toBe(404);
    expect((await get(outsider, paths()[1])).data.exams).toEqual([]);
  });
});

describe("audit log", () => {
  it("the admin searches by user, kind and time", async () => {
    const all = await get(admin, "/api/admin/audit-logs?limit=5");
    expect(all.status).toBe(200);
    expect(all.data.items).toHaveLength(5);
    expect(all.data.next_before_id).toBe(all.data.items[4].id);

    const exports = await get(admin, `/api/admin/audit-logs?action=report&user=${encodeURIComponent(adminUser.fullName)}`);
    expect(exports.data.items.length).toBeGreaterThan(0);
    expect(exports.data.items.every((i: { action: string; actor_id: string }) => i.action === "report.export" && i.actor_id === adminUser.id)).toBe(true);
    expect(exports.data.items[0]).toMatchObject({ actor_name: adminUser.fullName, actor_role: "academic_admin" });

    const future = new Date(Date.now() + 3600_000).toISOString();
    expect((await get(admin, `/api/admin/audit-logs?from=${encodeURIComponent(future)}`)).data.items).toEqual([]);
    const older = await get(admin, `/api/admin/audit-logs?limit=5&before=${all.data.next_before_id}`);
    expect(older.data.items[0].id).toBeLessThan(all.data.items[4].id);
  });

  it("bad filters are refused; nobody else can read it; there is no way to write through the API", async () => {
    for (const query of ["action=Auth", "action=a.b.c", "from=yesterday", "limit=1000", "before=-1"]) {
      expect((await admin.request(`/api/admin/audit-logs?${query}`)).status, query).toBe(400);
    }
    expect((await anonymous.request("/api/admin/audit-logs")).status).toBe(401);
    expect((await owner.request("/api/admin/audit-logs")).status).toBe(403);
    expect((await student.request("/api/admin/audit-logs")).status).toBe(403);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect((await admin.request("/api/admin/audit-logs", { method, json: {} })).status, method).toBe(405);
      expect((await admin.request("/api/admin/audit-logs/1", { method, json: {} })).status, method).toBe(404);
    }
  });
});

describe("sign-in limits (review findings 5 and 9)", () => {
  it("a student code and its e-mail form share one budget", async () => {
    const target = await createTestUser("student");
    for (let i = 0; i < 5; i++) expect((await new Browser().login({ identifier: target.identifier, password: "wrong" })).status).toBe(401);
    for (let i = 0; i < 5; i++) expect((await new Browser().login({ identifier: target.email, password: "wrong" })).status).toBe(401);
    expect((await new Browser().login(target)).status).toBe(429);
    expect((await new Browser().login({ identifier: target.email, password: target.password })).status).toBe(429);
  });

  it("guessing the current password on the change form is limited the same way", async () => {
    const target = await createTestUser("teacher");
    const browser = await loggedIn(target);
    const attempt = (current: string) => browser.request("/api/auth/password", { json: { current_password: current, new_password: `New-${unique()}-${unique()}` } });
    for (let i = 0; i < 10; i++) expect((await attempt("not-the-password")).status).toBe(401);
    expect((await attempt(target.password)).status).toBe(429);
    // The password was not changed.
    expect((await withPg((db) => db.query("select count(*)::int n from public.audit_logs where action = 'auth.password_change' and entity_id = $1", [target.id]))).rows[0].n).toBe(0);
  });
});
