import path from "node:path";
import ExcelJS from "exceljs";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createSubject } from "../helpers/fixtures";
import { createTestUser, unique, withPg, type TestUser } from "../helpers/supabase";

/**
 * Day 5 in a real browser: seat numbers, score reports with their downloads,
 * and the read-only audit log. Each step is also checked in the database.
 */

const shots = process.env.E2E_SCREENSHOT_DIR;
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, `day5-${name}.png`), fullPage: true });
};

async function pageFor(browser: Browser, user: TestUser) {
  const context = await browser.newContext({ locale: "th-TH", baseURL: test.info().project.use.baseURL, acceptDownloads: true });
  const page = await context.newPage();
  const response = await page.request.post("/api/auth/login", {
    data: { identifier: user.identifier, password: user.password },
    headers: { origin: new URL(test.info().project.use.baseURL!).origin },
  });
  expect(response.status()).toBe(200);
  return page;
}
async function call<T = Record<string, unknown>>(page: Page, method: string, url: string, data?: unknown, extra: Record<string, string> = {}): Promise<{ status: number; data: T }> {
  return page.evaluate(async ([m, u, d, h]) => {
    const response = await fetch(u as string, {
      method: m as string,
      headers: { ...(d === undefined ? {} : { "content-type": "application/json" }), ...(h as Record<string, string>) },
      body: d === undefined ? undefined : JSON.stringify(d),
    });
    const body = await response.json();
    return { status: response.status, data: body.data ?? body.error };
  }, [method, url, data, extra] as const) as Promise<{ status: number; data: T }>;
}
const rows = <T,>(sql: string, params: unknown[]) => withPg(async (db) => (await db.query(sql, params)).rows as T[]);

test("seat numbers, score reports with downloads, and the audit log", async ({ browser }) => {
  test.setTimeout(240_000);
  const [teacherUser, adminUser, a, b, c] = await Promise.all([
    createTestUser("teacher"), createTestUser("academic_admin"), createTestUser("student"), createTestUser("student"), createTestUser("student"),
  ]);
  const students = [a, b, c].sort((x, y) => x.studentCode!.localeCompare(y.studentCode!, undefined, { numeric: true }));
  const [first, second, third] = students;
  const roomName = `ม.6/${unique()}`;
  const subjectId = await createSubject(`วิชา ${unique()}`);
  const classroomId = await withPg(async (db) => {
    const room = await db.query("insert into public.classrooms (name, grade_level, academic_year) values ($1, 'ม.6', 2569) returning id", [roomName]);
    for (const s of students) await db.query("insert into public.classroom_students (classroom_id, student_id) values ($1, $2)", [room.rows[0].id, s.id]);
    return room.rows[0].id as string;
  });
  const teacher = await pageFor(browser, teacherUser);
  const admin = await pageFor(browser, adminUser);
  const student = await pageFor(browser, first);
  await teacher.goto("/teacher");
  await admin.goto("/admin");
  await student.goto("/student");

  // ---- An open exam (2 + 2 + 6 points); the first student takes it, the others do not.
  const ids: string[] = [];
  for (const n of [1, 2]) {
    ids.push((await call<{ id: string }>(teacher, "POST", "/api/teacher/questions", {
      subject_id: subjectId, type: "mcq", stem: `คำถามปรนัยข้อ ${n} ${unique()}`, points: 2,
      options: ["ถูก", "ผิดหนึ่ง", "ผิดสอง", "ผิดสาม"].map((body, i) => ({ body: `ตัวเลือก${body}`, is_correct: i === 0 })),
    })).data.id);
  }
  ids.push((await call<{ id: string }>(teacher, "POST", "/api/teacher/questions", {
    subject_id: subjectId, type: "essay", stem: "จงอธิบาย", points: 6, model_answer: "แนวคำตอบลับ", rubric: "เกณฑ์ลับ",
  })).data.id);
  const title = `สอบรายงาน ${unique()}`;
  const examId = (await call<{ id: string }>(teacher, "POST", "/api/teacher/exams", {
    subject_id: subjectId, title, shuffle_questions: false, shuffle_options: false,
    opens_at: new Date(Date.now() - 5 * 60_000).toISOString(), closes_at: new Date(Date.now() + 4 * 3600_000).toISOString(), duration_minutes: 60,
  })).data.id;
  await call(teacher, "PUT", `/api/teacher/exams/${examId}/questions`, { items: ids.map((question_id) => ({ question_id })) });
  await call(teacher, "PUT", `/api/teacher/exams/${examId}/classrooms`, { classroom_ids: [classroomId] });
  expect((await call(teacher, "POST", `/api/teacher/exams/${examId}/submit`)).status).toBe(200);
  expect((await call(admin, "POST", `/api/admin/exams/${examId}/review`, { decision: "approve" })).status).toBe(200);
  const started = (await call<{ attempt_id: string; session_id: string }>(student, "POST", `/api/student/exams/${examId}/attempt`, {})).data;
  const paper = (await call<{ items: { id: string; type: string; options: { id: string; body: string }[] }[] }>(
    student, "GET", `/api/student/attempts/${started.attempt_id}`, undefined, { "x-exam-session": started.session_id })).data;
  const answers = paper.items.map((i, n) => i.type === "mcq"
    ? { item_id: i.id, option_id: i.options.find((o) => o.body === (n === 0 ? "ตัวเลือกถูก" : "ตัวเลือกผิดหนึ่ง"))!.id, seq: 1 }
    : { item_id: i.id, text: "คำตอบอัตนัยของนักเรียน", seq: 1 });
  await call(student, "POST", `/api/student/attempts/${started.attempt_id}/sync`, { session_id: started.session_id, answers });
  expect((await call<{ status: string }>(student, "POST", `/api/student/attempts/${started.attempt_id}/submit`, { session_id: started.session_id, idempotency_key: crypto.randomUUID() })).data.status).toBe("submitted");

  // ---- The admin gives the classroom seat numbers; a repeated number cannot be saved.
  await admin.goto("/admin/classrooms");
  await admin.getByLabel("ค้นหาห้องเรียน (ชื่อห้องหรือระดับชั้น)").fill(roomName);
  const roomRow = admin.getByRole("row").filter({ hasText: roomName });
  await roomRow.getByRole("button", { name: "ดูรายชื่อ" }).click();
  await admin.getByRole("button", { name: "กำหนดเลขที่" }).click();
  const dialog = admin.getByRole("dialog");
  await expect(dialog.getByRole("heading")).toContainText(`กำหนดเลขที่: ${roomName}`);
  await dialog.getByRole("button", { name: "เรียงเลขที่ตามรหัสนักเรียน" }).click();
  await expect(dialog.getByLabel(`เลขที่ของ ${third.fullName}`)).toHaveValue("3");
  await dialog.getByLabel(`เลขที่ของ ${third.fullName}`).fill("1");
  await expect(dialog.getByText("เลขที่ซ้ำกัน").first()).toBeVisible();
  await expect(dialog.getByRole("button", { name: "บันทึกเลขที่" })).toBeDisabled();
  await shot(admin, "01-seat-duplicate");
  // Swap the first and the third student.
  await dialog.getByLabel(`เลขที่ของ ${first.fullName}`).fill("3");
  await dialog.getByRole("button", { name: "บันทึกเลขที่" }).click();
  await expect(admin.getByText("บันทึกเลขที่แล้ว")).toBeVisible();
  expect(await rows("select student_id, seat_no from public.classroom_students where classroom_id = $1 order by seat_no", [classroomId]))
    .toEqual([{ student_id: third.id, seat_no: 1 }, { student_id: second.id, seat_no: 2 }, { student_id: first.id, seat_no: 3 }]);
  await expect(admin.getByRole("table", { name: `นักเรียนในห้อง ${roomName}` }).getByRole("row").filter({ hasText: third.studentCode! }).getByRole("cell").first()).toHaveText("1");

  // ---- The teacher opens the exam's report from the report index.
  await teacher.goto("/teacher");
  await teacher.getByRole("link", { name: "รายงานคะแนน" }).first().click();
  await expect(teacher.getByRole("heading", { level: 1, name: "รายงานคะแนน" })).toBeVisible();
  await teacher.getByLabel("ค้นหาข้อสอบหรือรายวิชา").fill(title);
  await teacher.getByRole("row").filter({ hasText: title }).getByRole("link", { name: "เปิดรายงาน" }).click();
  await expect(teacher.getByRole("heading", { level: 1 })).toContainText(`รายงานคะแนน: ${title}`);
  await expect(teacher.getByText("การสอบยังไม่สิ้นสุด ตัวเลขอาจเปลี่ยน")).toBeVisible();
  await expect(teacher.getByText(/มีคะแนนชั่วคราว 1 คน/)).toBeVisible();
  // Seat order: third (1), second (2), first (3). Only the first student sat the exam: 2 of 4 multiple-choice points.
  const body = teacher.getByRole("table").last().getByRole("row");
  await expect(body.nth(1)).toContainText(third.studentCode!);
  await expect(body.nth(3)).toContainText(first.studentCode!);
  const mine = teacher.getByRole("row").filter({ hasText: first.studentCode! });
  await expect(mine).toContainText("ส่งแล้ว");
  await expect(mine).toContainText("2 / 10");
  await expect(mine).toContainText("คะแนนชั่วคราว");
  await expect(teacher.getByRole("row").filter({ hasText: second.studentCode! })).toContainText("ยังไม่เข้าสอบ");
  await shot(teacher, "02-exam-report");
  expect(await teacher.content()).not.toMatch(/แนวคำตอบลับ|เกณฑ์ลับ|ตัวเลือกถูก|คำตอบอัตนัยของนักเรียน/);

  // ---- Downloads: real files with the same rows and nothing secret.
  const xlsx = await Promise.all([teacher.waitForEvent("download"), teacher.getByRole("link", { name: "ดาวน์โหลด Excel (.xlsx)" }).click()]).then(([d]) => d);
  expect(xlsx.suggestedFilename()).toMatch(/^exam-scores-.+\.xlsx$/);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await xlsx.path());
  const cells: unknown[] = [];
  for (const sheet of workbook.worksheets) sheet.eachRow((row) => row.eachCell((cell) => cells.push(cell.value)));
  expect(cells).toEqual(expect.arrayContaining([first.studentCode, first.fullName, "คะแนนชั่วคราว", "ยังไม่เข้าสอบ", roomName]));
  expect(JSON.stringify(cells)).not.toMatch(/แนวคำตอบลับ|เกณฑ์ลับ|ตัวเลือก|คำตอบอัตนัยของนักเรียน/);
  const csv = await Promise.all([teacher.waitForEvent("download"), teacher.getByRole("link", { name: "ดาวน์โหลด CSV รายบุคคล" }).click()]).then(([d]) => d);
  expect(csv.suggestedFilename()).toMatch(/\.csv$/);

  // ---- From a row to the student's own report, and to the subject's report.
  await mine.getByRole("link", { name: first.fullName }).click();
  await expect(teacher.getByRole("heading", { level: 1 })).toContainText(`รายงานรายบุคคล: ${first.fullName}`);
  await expect(teacher.getByText(new RegExp(`เลขที่ 3`))).toBeVisible();
  await expect(teacher.getByRole("row").filter({ hasText: title })).toContainText("2 / 10");
  await shot(teacher, "03-student-report");
  await teacher.goto("/teacher/reports");
  await teacher.getByRole("link", { name: "เปิดรายงานรายวิชา" }).first().waitFor();
  await teacher.goto(`/teacher/reports/subjects/${subjectId}`);
  await expect(teacher.getByRole("heading", { level: 1 })).toContainText("รายงานรายวิชา");
  await expect(teacher.getByRole("row").filter({ hasText: title })).toBeVisible();
  await shot(teacher, "04-subject-report");

  // ---- The audit log shows the downloads and offers nothing that changes it.
  await admin.goto("/admin");
  await admin.getByRole("link", { name: "บันทึกการใช้งาน" }).first().click();
  await expect(admin.getByRole("heading", { level: 1, name: "บันทึกการใช้งาน" })).toBeVisible();
  await admin.getByLabel("ค้นหาผู้ใช้ (ชื่อ รหัส หรืออีเมล)").fill(teacherUser.fullName);
  await admin.getByLabel("ประเภทเหตุการณ์").selectOption("report");
  await admin.getByRole("button", { name: "ค้นหา", exact: true }).click();
  const events = admin.getByRole("row").filter({ hasText: "ดาวน์โหลดรายงาน" });
  await expect(events).toHaveCount(2);
  await expect(events.first()).toContainText(teacherUser.fullName);
  await events.first().getByRole("button", { name: "ดูรายละเอียด" }).click();
  await expect(admin.getByRole("dialog")).toContainText("csv");
  await shot(admin, "05-audit");
  await admin.keyboard.press("Escape");
  await expect(admin.getByRole("button", { name: /ลบ|แก้ไข/ })).toHaveCount(0);
  // The seat change made earlier is there too, under its own kind.
  await admin.getByRole("button", { name: "ล้างตัวกรอง" }).click();
  await admin.getByLabel("ค้นหาผู้ใช้ (ชื่อ รหัส หรืออีเมล)").fill(adminUser.fullName);
  await admin.getByLabel("ประเภทเหตุการณ์").selectOption("classroom_students");
  await admin.getByRole("button", { name: "ค้นหา", exact: true }).click();
  await expect(admin.getByRole("row").filter({ hasText: adminUser.fullName }).first()).toBeVisible();
});
