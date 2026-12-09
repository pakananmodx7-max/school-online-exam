import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClassroom, createSubject } from "../helpers/fixtures";
import { createTestUser, unique, withPg, type TestUser } from "../helpers/supabase";

/**
 * Day 3 in a real browser: taking an exam, autosave, lock on leaving the page,
 * teacher unlock codes, suspension on the violation after the third unlock,
 * admin reinstatement, submission. Every step is also checked in the database,
 * because the screen is not what enforces the rules.
 */

const shots = process.env.E2E_SCREENSHOT_DIR;
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, `day3-${name}.png`), fullPage: true });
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

/** Calls the API from inside a signed-in page (the session cookie is Secure and httpOnly). */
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

const one = <T,>(sql: string, params: unknown[]) => withPg(async (db) => (await db.query(sql, params)).rows[0] as T);

type Scene = { examId: string; title: string; teacher: Page; admin: Page; student: Page; studentUser: TestUser };

/** An approved exam with three multiple-choice questions, open now, with one student. */
async function scene(browser: Browser, options: { proctor?: TestUser } = {}): Promise<Scene> {
  const [teacherUser, adminUser, studentUser] = await Promise.all([
    createTestUser("teacher"), createTestUser("academic_admin"), createTestUser("student"),
  ]);
  const subjectId = await createSubject(`วิชา ${unique()}`);
  const classroomId = await createClassroom([studentUser]);
  const teacher = await pageFor(browser, teacherUser);
  const admin = await pageFor(browser, adminUser);
  const student = await pageFor(browser, studentUser);
  await teacher.goto("/teacher");
  await admin.goto("/admin");

  const questionIds: string[] = [];
  for (const n of [1, 2, 3]) {
    const created = await call<{ id: string }>(teacher, "POST", "/api/teacher/questions", {
      subject_id: subjectId, type: "mcq", stem: `คำถามข้อที่ ${n} ${unique()}`, points: n,
      options: ["หนึ่ง", "สอง", "สาม", "สี่"].map((body, i) => ({ body: `ตัวเลือก${body}`, is_correct: i === 0 })),
    });
    expect(created.status).toBe(201);
    questionIds.push(created.data.id);
  }
  const title = `สอบจริง ${unique()}`;
  const exam = await call<{ id: string }>(teacher, "POST", "/api/teacher/exams", {
    subject_id: subjectId, title,
    opens_at: new Date(Date.now() - 5 * 60_000).toISOString(), closes_at: new Date(Date.now() + 4 * 3600_000).toISOString(), duration_minutes: 60,
  });
  expect(exam.status).toBe(201);
  const examId = exam.data.id;
  expect((await call(teacher, "PUT", `/api/teacher/exams/${examId}/questions`, { items: questionIds.map((question_id) => ({ question_id })) })).status).toBe(200);
  expect((await call(teacher, "PUT", `/api/teacher/exams/${examId}/classrooms`, { classroom_ids: [classroomId] })).status).toBe(200);
  expect((await call(teacher, "POST", `/api/teacher/exams/${examId}/submit`)).status).toBe(200);
  expect((await call(admin, "POST", `/api/admin/exams/${examId}/review`, { decision: "approve" })).status).toBe(200);
  if (options.proctor) {
    expect((await call(teacher, "PUT", `/api/teacher/exams/${examId}/staff`, { staff: [{ teacher_id: options.proctor.id, duty: "proctor" }] })).status).toBe(200);
  }
  return { examId, title, teacher, admin, student, studentUser };
}

const runner = (page: Page) => page.locator("[data-phase]");
const lockPanel = (page: Page) => page.getByRole("alertdialog", { name: "ข้อสอบถูกล็อก" });

/** What the browser reports when the student switches to another tab. */
async function switchTab(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
    // The student comes back.
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

async function enterExam(s: Scene) {
  await s.student.goto("/student");
  await s.student.getByRole("article").filter({ hasText: s.title }).getByRole("link", { name: "เข้าสอบ" }).click();
  await expect(s.student.getByRole("heading", { level: 1, name: "เตรียมพร้อมก่อนเข้าสอบ" })).toBeVisible();
  await s.student.getByRole("button", { name: "เริ่มทำข้อสอบ" }).click();
  await expect(runner(s.student)).toHaveAttribute("data-phase", "in_progress");
  return (await runner(s.student).getAttribute("data-attempt-id"))!;
}

/** The teacher issues a code on the monitor page and the student types it in. */
async function unlockWithNewCode(s: Scene, staff: Page): Promise<string> {
  await staff.goto(`/teacher/exams/${s.examId}/monitor`);
  await staff.getByRole("button", { name: "ออกรหัสปลดล็อก" }).click();
  const code = (await staff.getByTestId("unlock-code").innerText()).replace(/\D/g, "");
  expect(code).toMatch(/^\d{6}$/);
  await staff.getByRole("dialog").getByRole("button", { name: "ปิด", exact: true }).click();
  await s.student.getByLabel("รหัสปลดล็อกจากครู").fill(code);
  await s.student.getByRole("button", { name: "ปลดล็อก" }).click();
  await expect(runner(s.student)).toHaveAttribute("data-phase", "in_progress");
  return code;
}

test("exam flow: autosave, lock, three unlocks, suspension, reinstatement, submit", async ({ browser }) => {
  test.setTimeout(240_000);
  const proctorUser = await createTestUser("teacher");
  const s = await scene(browser, { proctor: proctorUser });
  const proctor = await pageFor(browser, proctorUser);
  const { student, admin } = s;

  // ---- Start: the paper, the timer and the save status are on screen; no key reaches the browser.
  const bodies: string[] = [];
  student.on("response", async (response) => {
    if (response.url().includes("/api/student/")) bodies.push(await response.text().catch(() => ""));
  });
  const attemptId = await enterExam(s);
  await expect(student.getByRole("timer", { name: "เวลาที่เหลือ" })).toHaveText(/^0?0?:?5\d:\d\d$|^00:5\d:\d\d$/);
  await expect(student.getByRole("navigation", { name: "รายการข้อสอบ" })).toBeAttached();
  await shot(student, "01-exam");

  // ---- Answer question 1: saved on change, and really in the database.
  await student.getByRole("radio").nth(1).check();
  await expect(student.getByTestId("save-status")).toContainText("บันทึกแล้ว");
  const saved = await one<{ n: number; option: string }>(
    "select count(*)::int n, min(selected_option_id::text) option from public.attempt_answers where attempt_id = $1", [attemptId]);
  expect(saved.n).toBe(1);

  // ---- Leaving the page locks the attempt on the server.
  await switchTab(student);
  await expect(lockPanel(student)).toBeVisible();
  await expect(student.getByText("คำตอบที่บันทึกไว้ยังอยู่ครบ")).toBeVisible();
  await expect(student.getByText("ปลดล็อกแล้ว 0 จาก 3 ครั้ง")).toBeVisible();
  await expect(student.getByRole("timer", { name: "เวลาที่เหลือ" })).toBeVisible();
  await expect.poll(async () => (await one<{ status: string }>("select status from public.attempts where id = $1", [attemptId])).status).toBe("locked");
  await shot(student, "02-locked");

  // The lock is not a screen: while locked the server gives no questions and takes no answers.
  const sessionRow = await one<{ session_id: string; item: string }>(
    "select a.session_id, (select id::text from public.exam_items where exam_version_id = a.exam_version_id limit 1) item from public.attempts a where a.id = $1", [attemptId]);
  const lockedPaper = await call<{ status: string; items?: unknown[] }>(student, "GET", `/api/student/attempts/${attemptId}`, undefined, { "x-exam-session": sessionRow.session_id });
  expect(lockedPaper.data.status).toBe("locked");
  expect(lockedPaper.data.items ?? []).toHaveLength(0);
  const lockedSync = await call<{ ok: boolean; reason: string }>(student, "POST", `/api/student/attempts/${attemptId}/sync`, {
    session_id: sessionRow.session_id, answers: [{ item_id: sessionRow.item, text: "แอบส่ง", seq: 999 }],
  });
  expect(lockedSync.data).toMatchObject({ ok: false, reason: "ATTEMPT_LOCKED" });

  // A wrong code does not unlock.
  await student.getByLabel("รหัสปลดล็อกจากครู").fill("000000");
  await student.getByRole("button", { name: "ปลดล็อก" }).click();
  await expect(student.getByRole("alert").filter({ hasText: "รหัสไม่ถูกต้อง" })).toBeVisible();
  await expect(lockPanel(student)).toBeVisible();

  // ---- Unlock 1: the assigned proctor issues the code. The answer is still selected afterwards.
  const firstCode = await unlockWithNewCode(s, proctor);
  await expect(student.getByRole("radio").nth(1)).toBeChecked();
  await shot(proctor, "03-monitor");

  // ---- Lock 2, by leaving fullscreen when the browser allows fullscreen at all.
  const wasFullscreen = await student.evaluate(() => document.fullscreenElement !== null);
  if (wasFullscreen) await student.evaluate(() => document.exitFullscreen());
  else await switchTab(student);
  await expect(lockPanel(student)).toBeVisible();
  await expect(student.getByText("ปลดล็อกแล้ว 1 จาก 3 ครั้ง")).toBeVisible();

  // A used code cannot be used again.
  await student.getByLabel("รหัสปลดล็อกจากครู").fill(firstCode);
  await student.getByRole("button", { name: "ปลดล็อก" }).click();
  await expect(student.getByRole("alert").filter({ hasText: "รหัสไม่ถูกต้อง" })).toBeVisible();
  await expect(lockPanel(student)).toBeVisible();

  await unlockWithNewCode(s, proctor);

  // ---- Lock 3 and unlock 3 (by the admin this time).
  await switchTab(student);
  await expect(lockPanel(student)).toBeVisible();
  await unlockWithNewCode(s, admin);
  await expect(student.getByText(/ปลดล็อกครบ 3 ครั้งแล้ว/)).toBeVisible();
  expect((await one<{ unlock_count: number }>("select unlock_count from public.attempts where id = $1", [attemptId])).unlock_count).toBe(3);

  // ---- The next violation suspends: no code field, answers kept.
  await switchTab(student);
  await expect(student.getByRole("heading", { level: 1, name: "การสอบถูกระงับ" })).toBeVisible();
  await expect(student.getByLabel("รหัสปลดล็อกจากครู")).toHaveCount(0);
  await expect(student.getByText("คำตอบที่บันทึกไว้ยังอยู่ครบ")).toBeVisible();
  await shot(student, "04-suspended");
  const suspended = await one<{ status: string; n: number }>(
    "select a.status, (select count(*)::int from public.attempt_answers where attempt_id = a.id) n from public.attempts a where a.id = $1", [attemptId]);
  expect(suspended).toEqual({ status: "suspended", n: 1 });

  // The proctor sees it but has no way to reinstate; no code can be issued any more.
  await proctor.goto(`/teacher/exams/${s.examId}/monitor`);
  await expect(proctor.getByRole("row").filter({ hasText: s.studentUser.identifier }).getByText("ถูกระงับ")).toBeVisible();
  await expect(proctor.getByRole("button", { name: "คืนสถานะ" })).toHaveCount(0);
  await expect(proctor.getByRole("button", { name: "ออกรหัสปลดล็อก" })).toHaveCount(0);
  expect((await call(proctor, "POST", `/api/admin/attempts/${attemptId}/reinstate`, { reason: "ขอคืนสถานะเอง" })).status).toBe(403);

  // ---- The Academic Admin reinstates, with a reason.
  await admin.goto(`/teacher/exams/${s.examId}/monitor`);
  await admin.getByRole("button", { name: "คืนสถานะ" }).click();
  await admin.getByLabel(/เหตุผล/).fill("ไฟดับทั้งห้องสอบ ตรวจสอบแล้วไม่ใช่ความผิดของนักเรียน");
  await admin.getByRole("button", { name: "ยืนยันคืนสถานะ" }).click();
  await expect(admin.getByRole("row").filter({ hasText: s.studentUser.identifier }).getByText("กำลังสอบ")).toBeVisible();
  await shot(admin, "05-admin-monitor");
  const audit = await one<{ n: number }>("select count(*)::int n from public.audit_logs where action = 'attempt.reinstate' and entity_id = $1", [attemptId]);
  expect(audit.n).toBe(1);

  // ---- The student comes back and finds the same answer.
  await student.getByRole("button", { name: "กลับเข้าสอบ" }).click({ timeout: 40_000 });
  await student.getByRole("button", { name: "กลับเข้าสอบ" }).click();
  await expect(runner(student)).toHaveAttribute("data-phase", "in_progress");
  await expect(student.getByRole("radio").nth(1)).toBeChecked();

  // ---- Submit, with confirmation.
  await student.getByRole("button", { name: "ส่งข้อสอบ", exact: true }).click();
  await expect(student.getByRole("dialog")).toContainText("2"); // two questions unanswered
  await shot(student, "06-submit-dialog");
  await student.getByRole("button", { name: "ยืนยันส่งข้อสอบ" }).click();
  await expect(student.getByRole("heading", { level: 1, name: "ส่งข้อสอบเรียบร้อยแล้ว" })).toBeVisible();
  await shot(student, "07-finished");
  const final = await one<{ status: string; submit_reason: string; n: number }>(
    "select a.status, a.submit_reason, (select count(*)::int from public.attempt_answers where attempt_id = a.id) n from public.attempts a where a.id = $1", [attemptId]);
  expect(final).toEqual({ status: "submitted", submit_reason: "student", n: 1 });

  // After submission the server refuses answers, and going back shows the finished state.
  const late = await call<{ ok: boolean; reason: string }>(student, "POST", `/api/student/attempts/${attemptId}/sync`, {
    session_id: sessionRow.session_id, answers: [{ item_id: sessionRow.item, text: "หลังส่ง", seq: 9999 }],
  });
  expect(late.data).toMatchObject({ ok: false, reason: "ATTEMPT_SUBMITTED" });
  await student.goto("/student");
  await expect(student.getByRole("article").filter({ hasText: s.title }).getByText("ส่งข้อสอบแล้ว")).toBeVisible();

  // Nothing the student's browser received contained an answer key or a score.
  const everything = bodies.join("\n");
  expect(everything).not.toMatch(/is_correct|correct_option|model_answer|rubric|auto_score|auto_points/);

  // The event history the staff see has every step, with server times.
  const events = await withPg(async (db) => (await db.query("select type from public.attempt_events where attempt_id = $1 order by created_at, id", [attemptId])).rows.map((r) => r.type as string));
  for (const type of ["started", "tab_hidden", "locked", "unlocked", "suspended", "reinstated", "submitted"]) expect(events).toContain(type);
  expect(events.filter((t) => t === "unlocked")).toHaveLength(3);
});

test("answers survive a network drop; a refresh locks; a second device locks and takes the session over", async ({ browser }) => {
  test.setTimeout(180_000);
  const s = await scene(browser);
  const { student } = s;
  const attemptId = await enterExam(s);
  const answers = () => one<{ n: number }>("select count(*)::int n from public.attempt_answers where attempt_id = $1 and selected_option_id is not null", [attemptId]);

  await student.getByRole("radio").nth(0).check();
  await expect(student.getByTestId("save-status")).toContainText("บันทึกแล้ว");

  // ---- Offline: the answer is kept on the device and the page says so. This is not a violation.
  await student.context().setOffline(true);
  await student.getByRole("button", { name: "ข้อถัดไป" }).click();
  await student.getByRole("radio").nth(2).check();
  await expect(student.getByTestId("save-status")).toContainText("ออฟไลน์");
  expect((await answers()).n).toBe(1);
  await shot(student, "08-offline");
  await student.context().setOffline(false);
  await expect(student.getByTestId("save-status")).toContainText("บันทึกแล้ว", { timeout: 30_000 });
  expect((await answers()).n).toBe(2);
  expect((await one<{ status: string }>("select status from public.attempts where id = $1", [attemptId])).status).toBe("in_progress");

  // ---- Refresh: the attempt is the same one, and both answers are still there.
  await student.reload();
  await student.getByRole("button", { name: "กลับเข้าสอบ" }).click();
  await expect(runner(student)).toHaveAttribute("data-phase", /^(in_progress|locked)$/);
  expect(await runner(student).getAttribute("data-attempt-id")).toBe(attemptId);
  expect((await answers()).n).toBe(2);
  expect((await one<{ n: number }>("select count(*)::int n from public.attempts where student_id = $1", [s.studentUser.id])).n).toBe(1);
  const afterReload = (await one<{ status: string }>("select status from public.attempts where id = $1", [attemptId])).status;
  // Refreshing is leaving the page. The server locks the attempt when the page comes back in,
  // whether or not the browser reported anything, and it is one violation.
  expect(afterReload).toBe("locked");
  await expect(lockPanel(student)).toBeVisible();
  expect(await one("select violation_count, unlock_count from public.attempts where id = $1", [attemptId])).toEqual({ violation_count: 1, unlock_count: 0 });
  // Either the browser's own report on the way out or the server's re-entry rule locked it: one violation, never two.
  const kinds = await withPg(async (db) => (await db.query("select type from public.attempt_events where attempt_id = $1 order by id", [attemptId])).rows.map((r) => r.type as string));
  expect(kinds.filter((k) => k === "locked")).toHaveLength(1);
  await unlockWithNewCode(s, s.teacher);
  await expect(student.getByRole("radio").nth(0)).toBeChecked();

  // ---- The same student signs in on a second device: the first one is cut off.
  // The server ignores a repeated entry in the first 5 seconds of an attempt (a double call while
  // starting), so wait until that has passed: from then on, entering again must lock.
  await expect.poll(async () => (await one<{ old: boolean }>("select now() - started_at > interval '6 seconds' old from public.attempts where id = $1", [attemptId])).old, { timeout: 10_000 }).toBe(true);
  const second = await pageFor(browser, s.studentUser);
  await second.goto(`/student/exams/${s.examId}`);
  await second.getByRole("button", { name: "กลับเข้าสอบ" }).click();
  // Entering again is leaving the exam page, on any device: the attempt is locked for both.
  await expect(lockPanel(second)).toBeVisible();
  expect((await one<{ status: string }>("select status from public.attempts where id = $1", [attemptId])).status).toBe("locked");
  // The first device's next sync (at most one heartbeat later) is refused, and it says so.
  await expect(runner(student)).toHaveAttribute("data-phase", "replaced", { timeout: 30_000 });
  await shot(student, "09-session-replaced");
  expect((await one<{ n: number }>("select count(*)::int n from public.attempt_events where attempt_id = $1 and type = 'session_takeover'", [attemptId])).n).toBeGreaterThan(0);
});

test("when time runs out the page stops and the server submits what was saved", async ({ browser }) => {
  test.setTimeout(120_000);
  const s = await scene(browser);
  const attemptId = await enterExam(s);
  await s.student.getByRole("radio").nth(0).check();
  await expect(s.student.getByTestId("save-status")).toContainText("บันทึกแล้ว");

  // Move the server deadline to a few seconds from now; the page learns it from its next sync.
  await withPg((db) => db.query("update public.attempts set deadline_at = now() + interval '25 seconds' where id = $1", [attemptId]));
  await expect(s.student.getByRole("heading", { level: 1, name: "ส่งข้อสอบเรียบร้อยแล้ว" })).toBeVisible({ timeout: 70_000 });
  await expect(s.student.getByText("หมดเวลา ระบบส่งข้อสอบให้แล้ว")).toBeVisible();
  const row = await one<{ status: string; submit_reason: string; n: number }>(
    "select a.status, a.submit_reason, (select count(*)::int from public.attempt_answers where attempt_id = a.id) n from public.attempts a where a.id = $1", [attemptId]);
  expect(row).toEqual({ status: "submitted", submit_reason: "timeout", n: 1 });
});

test("admin can add time, close the exam and cancel one in an emergency from the control pages", async ({ browser }) => {
  test.setTimeout(180_000);
  const s = await scene(browser);
  const { admin } = s;
  const attemptId = await enterExam(s);
  const before = await one<{ deadline_at: Date }>("select deadline_at from public.attempts where id = $1", [attemptId]);

  // The overview lists the open exam and links to its monitor.
  await admin.goto("/admin/control");
  await expect(admin.getByRole("heading", { level: 1, name: "ควบคุมการสอบ" })).toBeVisible();
  await expect(admin.getByText(s.title)).toBeVisible();

  await admin.goto(`/teacher/exams/${s.examId}/monitor`);
  await admin.getByRole("button", { name: "เพิ่มเวลา" }).click();
  await admin.getByLabel("จำนวนนาทีที่เพิ่ม").fill("10");
  await admin.getByLabel(/เหตุผล/).fill("เครื่องของนักเรียนค้าง ต้องเปลี่ยนเครื่อง");
  await admin.getByRole("button", { name: "ยืนยันเพิ่มเวลา" }).click();
  await expect.poll(async () => {
    const now = await one<{ deadline_at: Date }>("select deadline_at from public.attempts where id = $1", [attemptId]);
    return Math.round((now.deadline_at.getTime() - before.deadline_at.getTime()) / 60_000);
  }).toBe(10);
  expect((await one<{ n: number }>("select count(*)::int n from public.attempt_events where attempt_id = $1 and type = 'time_extended'", [attemptId])).n).toBe(1);

  // Emergency cancel: reason required, nothing deleted, the student is told.
  await s.student.getByRole("radio").nth(0).check();
  await expect(s.student.getByTestId("save-status")).toContainText("บันทึกแล้ว");
  await admin.getByRole("button", { name: "ยกเลิกการสอบฉุกเฉิน" }).click();
  await admin.getByLabel(/เหตุผล/).fill("ข้อสอบรั่วก่อนเวลาสอบ");
  await admin.getByRole("button", { name: "ยืนยันยกเลิกการสอบ" }).click();
  await expect.poll(async () => (await one<{ status: string }>("select status from public.exams where id = $1", [s.examId])).status).toBe("cancelled");
  const row = await one<{ status: string; n: number }>(
    "select a.status, (select count(*)::int from public.attempt_answers where attempt_id = a.id) n from public.attempts a where a.id = $1", [attemptId]);
  expect(row).toEqual({ status: "cancelled", n: 1 });
  await expect(runner(s.student)).toHaveAttribute("data-phase", "cancelled", { timeout: 40_000 });
  await shot(s.student, "10-cancelled");

  // A teacher has no cancel button and the server refuses the call.
  await s.teacher.goto(`/teacher/exams/${s.examId}/monitor`);
  await expect(s.teacher.getByRole("heading", { level: 1 })).toContainText("ควบคุมการสอบ");
  await expect(s.teacher.getByRole("button", { name: "ยกเลิกการสอบฉุกเฉิน" })).toHaveCount(0);
  expect((await call(s.teacher, "POST", `/api/admin/exams/${s.examId}/cancel`, { reason: "ครูขอยกเลิกเอง" })).status).toBe(403);
});
