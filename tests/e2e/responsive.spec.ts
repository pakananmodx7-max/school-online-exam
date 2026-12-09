import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createTestUser, unique, withPg, type TestUser } from "../helpers/supabase";

/**
 * Every existing page, for every role, at phone / tablet / desktop width:
 *   - the page renders its heading
 *   - nothing makes the page scroll sideways (Thai text or tables overflowing)
 *   - navigation is reachable (sidebar on desktop, drawer below lg)
 */

const VIEWPORTS = [
  { name: "mobile", width: 360, height: 740 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

const PAGES: Record<"academic_admin" | "teacher" | "student", string[]> = {
  academic_admin: [
    "/admin", "/admin/users", "/admin/users/import", "/admin/classrooms", "/admin/subjects",
    "/admin/exams", "/admin/settings/exam-policy", "/teacher", "/change-password",
  ],
  teacher: ["/teacher", "/teacher/exams", "/teacher/exams/new", "/teacher/questions", "/teacher/questions/import", "/change-password"],
  student: ["/student", "/change-password"],
};

const shots = process.env.E2E_SCREENSHOT_DIR;
const users = {} as Record<keyof typeof PAGES, TestUser>;
/** One examinee per width, so each sees the exam page from the start. */
const examinees = {} as Record<(typeof VIEWPORTS)[number]["name"], TestUser>;
let openExamId = "";
let roomId = "";

test.beforeAll(async ({ browser }) => {
  [users.academic_admin, users.teacher, users.student] = await Promise.all([
    createTestUser("academic_admin"),
    createTestUser("teacher"),
    createTestUser("student"),
  ]);
  // Real rows with long Thai text, so tables and cards are exercised.
  await withPg(async (db) => {
    const room = await db.query(
      `insert into public.classrooms (name, grade_level, academic_year) values ($1, 'มัธยมศึกษาปีที่ 4', 2569) returning id`,
      [`ม.4/${unique()}`],
    );
    roomId = room.rows[0].id;
    await db.query(`insert into public.classroom_students values ($1, $2)`, [roomId, users.student.id]);
    for (const viewport of VIEWPORTS) {
      examinees[viewport.name] = await createTestUser("student");
      await db.query(`insert into public.classroom_students values ($1, $2)`, [room.rows[0].id, examinees[viewport.name].id]);
    }
    await db.query(`insert into public.subjects (code, name) values ($1, $2)`, [
      unique("R").toUpperCase().slice(0, 12),
      "วิทยาศาสตร์และเทคโนโลยีเพื่อการพัฒนาคุณภาพชีวิตอย่างยั่งยืนในศตวรรษที่ยี่สิบเอ็ด",
    ]);
    await db.query(`update public.profiles set full_name = $2 where id = $1`, [
      users.student.id,
      "เด็กชายกิตติพัฒน์วรเมธ ศรีสุวรรณวัฒนาพงศ์ไพบูลย์",
    ]);
  });

  // A real exam with long Thai text: one waiting for approval (admin review page),
  // one draft (teacher builder), one approved (student schedule).
  const baseURL = test.info().project.use.baseURL!;
  // Calls are made from inside a signed-in page: the session cookie is Secure and
  // httpOnly, so only the browser itself will send it.
  const session = async (user: TestUser) => {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();
    await signIn(page, user);
    await page.goto("/change-password");
    const call = (method: string, url: string, data?: unknown, extra: Record<string, string> = {}) =>
      page.evaluate(async ([m, u, d, h]) => {
        const response = await fetch(u as string, {
          method: m as string,
          headers: { ...(d === undefined ? {} : { "content-type": "application/json" }), ...(h as Record<string, string>) },
          body: d === undefined ? undefined : JSON.stringify(d),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(`${m} ${u}: ${response.status} ${JSON.stringify(body)}`);
        return body.data;
      }, [method, url, data, extra] as const);
    return { call, close: () => context.close() };
  };
  const teacher = await session(users.teacher);
  const admin = await session(users.academic_admin);
  const lookups = await teacher.call("GET", "/api/teacher/lookups");
  const subjectId = lookups.subjects.at(-1).id;
  const classroomId = roomId;
  const long = "จงพิจารณาข้อความต่อไปนี้แล้วเลือกคำตอบที่ถูกต้องที่สุดเกี่ยวกับกระบวนการสังเคราะห์ด้วยแสงของพืชในสภาพแวดล้อมที่มีแสงน้อย";
  const imported = await teacher.call("POST", "/api/teacher/questions/import/commit", {
    subject_id: subjectId,
    questions: [
      { type: "mcq", stem: long, points: 2, options: ["คลอโรฟิลล์ดูดกลืนแสงสีแดงและสีน้ำเงินได้ดีที่สุด", "พืชไม่ต้องการน้ำ", "ออกซิเจนเป็นสารตั้งต้น", "ไม่มีข้อใดถูก"].map((body, i) => ({ body, is_correct: i === 0 })) },
      { type: "essay", stem: "จงอธิบายความสัมพันธ์ระหว่างการสังเคราะห์ด้วยแสงและการหายใจระดับเซลล์", points: 10, model_answer: "ผลผลิตของกระบวนการหนึ่งเป็นสารตั้งต้นของอีกกระบวนการหนึ่ง" },
    ],
  });
  const questionIds = imported.question_ids as string[];
  const make = async (title: string, opensInMinutes = 60) => {
    const { id } = await teacher.call("POST", "/api/teacher/exams", {
      subject_id: subjectId, title,
      opens_at: new Date(Date.now() + opensInMinutes * 60_000).toISOString(), closes_at: new Date(Date.now() + 3 * 3600_000).toISOString(), duration_minutes: 60,
    });
    await teacher.call("PUT", `/api/teacher/exams/${id}/questions`, { items: questionIds.map((question_id) => ({ question_id })) });
    await teacher.call("PUT", `/api/teacher/exams/${id}/classrooms`, { classroom_ids: [classroomId] });
    return id as string;
  };
  const draft = await make("แบบทดสอบย่อยครั้งที่ 1 เรื่องการสังเคราะห์ด้วยแสง (ฉบับร่าง)");
  const pending = await make("การสอบกลางภาคเรียนที่ 2 ปีการศึกษา 2569 วิชาวิทยาศาสตร์และเทคโนโลยี");
  const approved = await make("การสอบปลายภาคเรียนที่ 2 ปีการศึกษา 2569");
  // Open right now: the exam page, the monitor and the control overview have something to show.
  openExamId = await make("การสอบย่อยวิชาวิทยาศาสตร์และเทคโนโลยี เรื่องการสังเคราะห์ด้วยแสงและการหายใจระดับเซลล์", -5);
  for (const id of [pending, approved, openExamId]) await teacher.call("POST", `/api/teacher/exams/${id}/submit`);
  for (const id of [approved, openExamId]) await admin.call("POST", `/api/admin/exams/${id}/review`, { decision: "approve" });
  PAGES.teacher.push(`/teacher/exams/${draft}`, `/teacher/exams/${pending}`, `/teacher/exams/${openExamId}/monitor`);
  PAGES.academic_admin.push(`/admin/exams/${pending}`, `/admin/exams/${approved}`, "/admin/control", `/teacher/exams/${openExamId}/monitor`);
  PAGES.student.push(`/student/exams/${openExamId}`);

  // Day 4 pages with real rows: a device check, and a finished exam that is graded and released.
  const student = await session(users.student);
  await student.call("POST", "/api/student/device-checks", {
    exam_id: openExamId, fullscreen_ok: true, visibility_ok: true, storage_ok: true, connection_ok: true, latency_ms: 85, clock_skew_seconds: 0, screen: "1366x768", touch_points: 0,
  });
  const doneExamId = await make("การสอบเก็บคะแนนครั้งที่ 3 เรื่องการสังเคราะห์ด้วยแสงและการหายใจระดับเซลล์ (ตรวจแล้ว)", -5);
  await teacher.call("POST", `/api/teacher/exams/${doneExamId}/submit`);
  await admin.call("POST", `/api/admin/exams/${doneExamId}/review`, { decision: "approve" });
  const started = await student.call("POST", `/api/student/exams/${doneExamId}/attempt`);
  const paper = await student.call("GET", `/api/student/attempts/${started.attempt_id}`, undefined, { "x-exam-session": started.session_id });
  const answers = (paper.items as { id: string; type: string; options: { id: string }[] }[]).map((i) =>
    i.type === "mcq" ? { item_id: i.id, option_id: i.options[0].id, seq: 1 }
      : { item_id: i.id, text: "การสังเคราะห์ด้วยแสงสร้างน้ำตาลและออกซิเจน ซึ่งการหายใจระดับเซลล์นำไปใช้สร้างพลังงาน แล้วปล่อยคาร์บอนไดออกไซด์และน้ำกลับมาเป็นสารตั้งต้นของการสังเคราะห์ด้วยแสงอีกครั้ง", seq: 1 });
  await student.call("POST", `/api/student/attempts/${started.attempt_id}/sync`, { session_id: started.session_id, answers });
  await student.call("POST", `/api/student/attempts/${started.attempt_id}/submit`, { session_id: started.session_id, idempotency_key: crypto.randomUUID() });
  await teacher.call("POST", `/api/teacher/exams/${doneExamId}/close`);
  const essayItem = (paper.items as { id: string; type: string }[]).find((i) => i.type === "essay")!;
  await teacher.call("PUT", `/api/teacher/attempts/${started.attempt_id}/grades/${essayItem.id}`, {
    points: 7.5, feedback: "อธิบายความสัมพันธ์ได้ครบถ้วน แต่ควรยกตัวอย่างสมการเคมีประกอบเพื่อให้คำตอบสมบูรณ์ยิ่งขึ้น",
  });
  await teacher.call("POST", `/api/teacher/exams/${doneExamId}/results`, { action: "release", visibility: "per_item" });
  await student.close();
  PAGES.teacher.push(`/teacher/exams/${openExamId}/readiness`, `/teacher/exams/${doneExamId}/grading`);
  PAGES.academic_admin.push(`/teacher/exams/${openExamId}/readiness`, `/teacher/exams/${doneExamId}/grading`);
  PAGES.student.push("/student/device-check", `/student/exams/${doneExamId}/result`);
  // Day 5 pages: reports with real rows, and the audit log.
  const reports = ["/teacher/reports", `/teacher/reports/exams/${doneExamId}`, `/teacher/reports/subjects/${subjectId}`, `/teacher/reports/students/${users.student.id}`];
  PAGES.teacher.push(...reports);
  PAGES.academic_admin.push(...reports, "/admin/audit");
  await teacher.close();
  await admin.close();
});

async function signIn(page: Page, user: TestUser) {
  const response = await page.request.post("/api/auth/login", {
    data: { identifier: user.identifier, password: user.password },
    headers: { origin: new URL(test.info().project.use.baseURL!).origin },
  });
  expect(response.status()).toBe(200);
}

async function expectNoSidewaysScroll(page: Page, label: string) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    const wide: string[] = [];
    if (root.scrollWidth > root.clientWidth + 1) {
      for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
        const rect = el.getBoundingClientRect();
        // Elements inside a horizontally scrollable wrapper are allowed to be wide.
        if (rect.right > root.clientWidth + 1 && !el.closest(".overflow-x-auto")) {
          wide.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`);
          if (wide.length >= 5) break;
        }
      }
    }
    return { scrollWidth: root.scrollWidth, clientWidth: root.clientWidth, wide };
  });
  expect(overflow.scrollWidth, `${label} scrolls sideways; offending: ${overflow.wide.join(" | ")}`).toBeLessThanOrEqual(
    overflow.clientWidth + 1,
  );
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.name} ${viewport.width}px`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("login page", async ({ page }) => {
      await page.goto("/login");
      await expect(page.getByRole("heading", { level: 1, name: "เข้าสู่ระบบ" })).toBeVisible();
      await expect(page.getByRole("button", { name: "เข้าสู่ระบบ" })).toBeVisible();
      await expectNoSidewaysScroll(page, "/login");
      if (shots) await page.screenshot({ path: path.join(shots, `${viewport.name}-login.png`), fullPage: true });
    });

    test("exam page: paper, lock screen", async ({ page }) => {
      await signIn(page, examinees[viewport.name]);
      await page.goto(`/student/exams/${openExamId}`);
      await page.getByRole("button", { name: "เริ่มทำข้อสอบ" }).click();
      await expect(page.locator("[data-phase]")).toHaveAttribute("data-phase", "in_progress");
      // Timer, save status, navigation and submit are all reachable at this width.
      await expect(page.getByRole("timer", { name: "เวลาที่เหลือ" })).toBeVisible();
      await page.getByRole("radio").or(page.getByRole("textbox")).first().waitFor();
      await expect(page.getByRole("button", { name: "ส่งข้อสอบ", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "ข้อถัดไป" })).toBeVisible();
      if (viewport.width < 1024) {
        await page.getByRole("button", { name: "ข้อทั้งหมด" }).click();
        await expect(page.getByRole("navigation", { name: "รายการข้อสอบ" })).toBeVisible();
        await expectNoSidewaysScroll(page, "exam navigator sheet");
        await page.getByRole("button", { name: /^ข้อ 2 / }).click(); // jumps and closes the sheet
        await expect(page.getByRole("navigation", { name: "รายการข้อสอบ" })).toBeHidden();
      } else {
        await expect(page.getByRole("navigation", { name: "รายการข้อสอบ" })).toBeVisible();
      }
      await expectNoSidewaysScroll(page, "exam page");
      if (shots) await page.screenshot({ path: path.join(shots, `${viewport.name}-student-exam.png`), fullPage: true });

      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      });
      await expect(page.getByRole("alertdialog", { name: "ข้อสอบถูกล็อก" })).toBeVisible();
      await expect(page.getByLabel("รหัสปลดล็อกจากครู")).toBeVisible();
      await expect(page.getByRole("button", { name: "ปลดล็อก" })).toBeVisible();
      await expectNoSidewaysScroll(page, "lock screen");
      if (shots) await page.screenshot({ path: path.join(shots, `${viewport.name}-student-locked.png`), fullPage: true });
    });

    for (const role of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
      test(`${role} pages`, async ({ page }) => {
        await signIn(page, users[role]);
        for (const url of PAGES[role]) {
          await page.goto(url);
          await expect(page).toHaveURL(new RegExp(`${url}$`));
          await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
          await page.waitForLoadState("networkidle");
          await expect(page.getByRole("status").filter({ hasText: "กำลังโหลด" })).toHaveCount(0);
          await expectNoSidewaysScroll(page, `${role} ${url}`);
          if (shots) {
            await page.screenshot({
              path: path.join(shots, `${viewport.name}-${role}${url.replaceAll("/", "_")}.png`),
              fullPage: true,
            });
          }
        }

        // Navigation and sign-out are reachable at this width.
        await page.goto(PAGES[role][0]);
        if (role === "student") {
          await expect(page.getByRole("button", { name: "ออกจากระบบ" })).toBeVisible();
        } else if (viewport.width >= 1024) {
          await expect(page.getByRole("navigation", { name: "เมนูหลัก" })).toBeVisible();
          await expect(page.getByRole("button", { name: "ออกจากระบบ" })).toBeVisible();
        } else {
          await expect(page.getByRole("navigation", { name: "เมนูหลัก" })).toBeHidden();
          await page.getByRole("button", { name: "เปิดเมนู" }).click();
          await expect(page.getByRole("navigation", { name: "เมนูหลัก" })).toBeVisible();
          await expect(page.getByRole("button", { name: "ออกจากระบบ" })).toBeVisible();
          await expectNoSidewaysScroll(page, `${role} drawer`);
          await page.keyboard.press("Escape");
          await expect(page.getByRole("navigation", { name: "เมนูหลัก" })).toBeHidden();
        }
      });
    }
  });
}
