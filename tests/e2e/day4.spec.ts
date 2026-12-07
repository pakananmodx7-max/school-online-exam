import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClassroom, createSubject } from "../helpers/fixtures";
import { createTestUser, unique, withPg, type TestUser } from "../helpers/supabase";

/**
 * Day 4 in a real browser: device check before the exam, the readiness
 * dashboard, essay grading, result publication, and the student's provisional
 * and final score. Each step is also checked in the database.
 */

const shots = process.env.E2E_SCREENSHOT_DIR;
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, `day4-${name}.png`), fullPage: true });
};

async function pageFor(browser: Browser, user: TestUser) {
  const context = await browser.newContext({ locale: "th-TH", baseURL: test.info().project.use.baseURL });
  const page = await context.newPage();
  const response = await page.request.post("/api/auth/login", {
    data: { identifier: user.identifier, password: user.password },
    headers: { origin: new URL(test.info().project.use.baseURL!).origin },
  });
  expect(response.status()).toBe(200);
  return page;
}

async function call<T = Record<string, unknown>>(page: Page, method: string, url: string, data?: unknown): Promise<{ status: number; data: T }> {
  return page.evaluate(async ([m, u, d]) => {
    const response = await fetch(u as string, {
      method: m as string,
      headers: d === undefined ? undefined : { "content-type": "application/json" },
      body: d === undefined ? undefined : JSON.stringify(d),
    });
    const body = await response.json();
    return { status: response.status, data: body.data ?? body.error };
  }, [method, url, data] as const) as Promise<{ status: number; data: T }>;
}
const one = <T,>(sql: string, params: unknown[]) => withPg(async (db) => (await db.query(sql, params)).rows[0] as T);

test("device check, exam with an essay, grading, provisional then final result", async ({ browser }) => {
  test.setTimeout(240_000);
  const [teacherUser, adminUser, studentUser, absentUser] = await Promise.all([
    createTestUser("teacher"), createTestUser("academic_admin"), createTestUser("student"), createTestUser("student"),
  ]);
  const subjectId = await createSubject(`วิชา ${unique()}`);
  const classroomId = await createClassroom([studentUser, absentUser]);
  const teacher = await pageFor(browser, teacherUser);
  const admin = await pageFor(browser, adminUser);
  const student = await pageFor(browser, studentUser);
  await teacher.goto("/teacher");
  await admin.goto("/admin");

  // ---- An approved exam, open now: two multiple-choice questions (2 points each) and one essay (6 points).
  const ids: string[] = [];
  for (const n of [1, 2]) {
    const q = await call<{ id: string }>(teacher, "POST", "/api/teacher/questions", {
      subject_id: subjectId, type: "mcq", stem: `คำถามปรนัยข้อ ${n} ${unique()}`, points: 2,
      options: ["ถูก", "ผิดหนึ่ง", "ผิดสอง", "ผิดสาม"].map((body, i) => ({ body: `ตัวเลือก${body}`, is_correct: i === 0 })),
    });
    ids.push(q.data.id);
  }
  const essay = await call<{ id: string }>(teacher, "POST", "/api/teacher/questions", {
    subject_id: subjectId, type: "essay", stem: "จงอธิบายวัฏจักรของน้ำ", points: 6,
    model_answer: "แนวคำตอบลับ: การระเหย การควบแน่น และหยาดน้ำฟ้า", rubric: "เกณฑ์ลับ: ครบสามขั้น 6 คะแนน",
  });
  ids.push(essay.data.id);
  const title = `สอบอัตนัย ${unique()}`;
  const examId = (await call<{ id: string }>(teacher, "POST", "/api/teacher/exams", {
    subject_id: subjectId, title, shuffle_questions: false, shuffle_options: false,
    opens_at: new Date(Date.now() - 5 * 60_000).toISOString(), closes_at: new Date(Date.now() + 4 * 3600_000).toISOString(), duration_minutes: 60,
  })).data.id;
  expect((await call(teacher, "PUT", `/api/teacher/exams/${examId}/questions`, { items: ids.map((question_id) => ({ question_id })) })).status).toBe(200);
  expect((await call(teacher, "PUT", `/api/teacher/exams/${examId}/classrooms`, { classroom_ids: [classroomId] })).status).toBe(200);
  expect((await call(teacher, "POST", `/api/teacher/exams/${examId}/submit`)).status).toBe(200);
  expect((await call(admin, "POST", `/api/admin/exams/${examId}/review`, { decision: "approve" })).status).toBe(200);

  // ---- Before the exam: the student checks the device from the schedule page.
  await student.goto("/student");
  await student.getByRole("link", { name: "ตรวจอุปกรณ์" }).click();
  await expect(student.getByRole("heading", { level: 1, name: "ตรวจความพร้อมของอุปกรณ์" })).toBeVisible();
  await student.getByRole("button", { name: "เริ่มตรวจอุปกรณ์" }).click();
  await expect(student.getByTestId("device-result")).toHaveText(/อุปกรณ์พร้อมสำหรับการสอบ/);
  await shot(student, "01-device-check");
  const stored = await one<{ browser: string; os: string; connection_ok: boolean; ready: boolean }>(
    "select browser, os, connection_ok, ready from public.device_checks where student_id = $1 order by id desc limit 1", [studentUser.id]);
  expect(stored).toMatchObject({ connection_ok: true, ready: true, os: "Linux" });
  expect(stored.browser).toMatch(/^Chrome \d+$/);

  // ---- The teacher's readiness dashboard shows who has checked and who has not.
  await teacher.goto(`/teacher/exams/${examId}/monitor`);
  await teacher.getByRole("link", { name: "ความพร้อมของอุปกรณ์" }).click();
  await expect(teacher.getByRole("heading", { level: 1 })).toContainText("ความพร้อมของอุปกรณ์");
  const readyRow = teacher.getByRole("row").filter({ hasText: studentUser.identifier });
  await expect(readyRow.getByText("พร้อม", { exact: true })).toBeVisible();
  await expect(readyRow).toContainText(stored.browser);
  await expect(teacher.getByRole("row").filter({ hasText: absentUser.identifier }).getByText("ยังไม่ได้ตรวจ")).toBeVisible();
  await expect(teacher.getByText(/พร้อมแล้ว 1 จาก 2 คน/)).toBeVisible();
  await shot(teacher, "02-readiness");

  // ---- The student is told about refreshing before starting, then takes the exam.
  await student.goto(`/student/exams/${examId}`);
  await expect(student.getByText(/ห้ามรีเฟรชหรือปิดหน้าสอบ/)).toBeVisible();
  await expect(student.getByText(/ถ้าอินเทอร์เน็ตหลุด ไม่ต้องรีเฟรช/)).toBeVisible();
  await student.getByRole("button", { name: "เริ่มทำข้อสอบ" }).click();
  await expect(student.locator("[data-phase]")).toHaveAttribute("data-phase", "in_progress");
  const attemptId = (await student.locator("[data-phase]").getAttribute("data-attempt-id"))!;
  await student.getByRole("radio").nth(0).check(); // question 1: correct
  await student.getByRole("button", { name: "ข้อถัดไป" }).click();
  await student.getByRole("radio").nth(1).check(); // question 2: wrong
  await student.getByRole("button", { name: "ข้อถัดไป" }).click();
  await student.getByRole("textbox").fill("น้ำระเหยเป็นไอ ควบแน่นเป็นเมฆ แล้วตกลงมาเป็นฝน");
  await expect(student.getByTestId("save-status")).toContainText("บันทึกแล้ว", { timeout: 15_000 });
  await student.getByRole("button", { name: "ส่งข้อสอบ", exact: true }).click();
  await student.getByRole("button", { name: "ยืนยันส่งข้อสอบ" }).click();
  await expect(student.getByRole("heading", { level: 1, name: "ส่งข้อสอบเรียบร้อยแล้ว" })).toBeVisible();
  expect(await one("select status, auto_score::float from public.attempts where id = $1", [attemptId])).toEqual({ status: "submitted", auto_score: 2 });

  // ---- No result yet.
  await student.goto("/student");
  const card = student.getByRole("article").filter({ hasText: title });
  await expect(card.getByText("ยังไม่ประกาศผล")).toBeVisible();
  await expect(card.getByRole("link", { name: "ดูผลสอบ" })).toHaveCount(0);
  await student.goto(`/student/exams/${examId}/result`);
  await expect(student.getByRole("main").getByText("ยังไม่ประกาศผล", { exact: true })).toBeVisible();
  await expect(student.getByTestId("result-score")).toHaveCount(0);

  // ---- The teacher cannot release while the exam is open; closes it; releases per question.
  await teacher.goto(`/teacher/exams/${examId}/monitor`);
  await teacher.getByRole("link", { name: "ตรวจข้อสอบและประกาศผล" }).click();
  await expect(teacher.getByRole("heading", { level: 1 })).toContainText("ตรวจข้อสอบ");
  await teacher.getByRole("radio", { name: /คะแนนรายข้อ/ }).check();
  await teacher.getByRole("button", { name: "ประกาศผลตอนนี้" }).click();
  await teacher.getByRole("button", { name: "ยืนยันประกาศผล" }).click();
  await expect(teacher.getByText(/ยังประกาศผลไม่ได้ เพราะการสอบยังไม่สิ้นสุด/).first()).toBeVisible();
  expect((await one<{ t: string | null }>("select results_released_at t from public.exams where id = $1", [examId])).t).toBeNull();

  expect((await call(teacher, "POST", `/api/teacher/exams/${examId}/close`)).status).toBe(200);
  await teacher.reload();
  await teacher.getByRole("radio", { name: /คะแนนรายข้อ/ }).check();
  await teacher.getByRole("button", { name: "ประกาศผลตอนนี้" }).click();
  await teacher.getByRole("button", { name: "ยืนยันประกาศผล" }).click();
  await expect(teacher.getByText("ประกาศผลแล้ว นักเรียนเห็นคะแนนได้")).toBeVisible();
  await shot(teacher, "03-grading-list");

  // ---- Provisional: the essay is not graded yet, and the page says so in words.
  const bodies: string[] = [];
  student.on("response", async (response) => {
    if (response.url().includes("/api/student/")) bodies.push(await response.text().catch(() => ""));
  });
  await student.goto("/student");
  await card.getByRole("link", { name: "ดูผลสอบ" }).click();
  await expect(student.getByRole("heading", { level: 1, name: "ผลสอบ" })).toBeVisible();
  await expect(student.getByTestId("result-score")).toHaveText("2 / 10");
  await expect(student.getByTestId("result-kind")).toContainText("คะแนนชั่วคราว");
  await expect(student.getByText(/ยังไม่ใช่คะแนนสุดท้าย เพราะข้อสอบอัตนัยยังตรวจไม่ครบ/)).toBeVisible();
  await shot(student, "04-result-provisional");

  // ---- The teacher grades the essay: name shown, rubric available, score and comment saved.
  const row = teacher.getByRole("row").filter({ hasText: studentUser.identifier });
  await expect(row).toContainText(studentUser.fullName);
  await expect(row.getByText("รอตรวจ")).toBeVisible();
  await row.getByRole("button", { name: "ตรวจ", exact: true }).click();
  await expect(teacher.getByRole("heading", { level: 2 }).filter({ hasText: studentUser.fullName })).toBeVisible();
  await expect(teacher.getByText("น้ำระเหยเป็นไอ ควบแน่นเป็นเมฆ แล้วตกลงมาเป็นฝน")).toBeVisible();
  await expect(teacher.getByText(/เกณฑ์ลับ: ครบสามขั้น/)).toBeAttached();
  const score = teacher.getByLabel(/^คะแนนข้อ \d+$/);
  await score.fill("9");
  await teacher.getByRole("button", { name: "บันทึกคะแนน", exact: true }).click();
  expect(await one<{ n: number }>("select count(*)::int n from public.essay_grades where attempt_id = $1", [attemptId])).toEqual({ n: 0 }); // over the maximum: nothing saved
  await score.fill("4.5");
  await teacher.getByLabel(/^ความคิดเห็นถึงนักเรียน ข้อ \d+$/).fill("อธิบายครบสามขั้น แต่ยังไม่ยกตัวอย่าง");
  await shot(teacher, "05-grading-panel");
  await teacher.getByRole("button", { name: "บันทึกคะแนน", exact: true }).click();
  await expect.poll(async () => (await one<{ points: string } | undefined>("select points from public.essay_grades where attempt_id = $1", [attemptId]))?.points).toBe("4.50");

  // ---- Final for the student: total, per question, the comment, and still no key anywhere.
  await student.reload();
  await expect(student.getByTestId("result-score")).toHaveText("6.5 / 10");
  await expect(student.getByTestId("result-kind")).toContainText("คะแนนสุดท้าย");
  await expect(student.getByText("อธิบายครบสามขั้น แต่ยังไม่ยกตัวอย่าง")).toBeVisible();
  await expect(student.getByRole("heading", { name: "คะแนนรายข้อ" })).toBeVisible();
  await shot(student, "06-result-final");
  const everything = bodies.join("\n") + (await student.content());
  expect(everything).not.toMatch(/is_correct|correct_option|model_answer|rubric|แนวคำตอบลับ|เกณฑ์ลับ/);

  // ---- Back on the list the teacher sees the student as done, with a final total.
  await teacher.getByRole("button", { name: "กลับไปรายชื่อ" }).click();
  await expect(teacher.getByRole("row").filter({ hasText: studentUser.identifier }).getByText("ตรวจครบ")).toBeVisible();
  await expect(teacher.getByRole("row").filter({ hasText: absentUser.identifier }).getByText("ยังไม่ส่ง")).toBeVisible();

  // ---- Taking the results back hides them from the student again.
  await teacher.getByRole("button", { name: "ซ่อนผลสอบ" }).click();
  await teacher.getByRole("button", { name: "ยืนยันซ่อนผลสอบ" }).click();
  await expect(teacher.getByText("ยังไม่ประกาศผล").first()).toBeVisible();
  await student.reload();
  await expect(student.getByRole("main").getByText("ยังไม่ประกาศผล", { exact: true })).toBeVisible();
  await expect(student.getByTestId("result-score")).toHaveCount(0);
});
