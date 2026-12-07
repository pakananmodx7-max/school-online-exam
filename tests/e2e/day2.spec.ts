import path from "node:path";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createClassroom, createSubject } from "../helpers/fixtures";
import { createTestUser, unique, withPg, type TestUser } from "../helpers/supabase";

const shots = process.env.E2E_SCREENSHOT_DIR;
const shot = async (page: Page, name: string) => {
  if (shots) await page.screenshot({ path: path.join(shots, `day2-${name}.png`), fullPage: true });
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

/** Bangkok wall-clock value for <input type="datetime-local">. */
const localInput = (minutesFromNow: number) =>
  new Date(Date.now() + minutesFromNow * 60_000 + 7 * 3600_000).toISOString().slice(0, 16);

const PASTED = `ข้อสอบกลางภาค
1. เมืองหลวงของประเทศไทยคือเมืองใด
ก. เชียงใหม่
ข. กรุงเทพมหานคร
ค. ภูเก็ต
ง. ขอนแก่น
เฉลย: ข

2. ข้อใดเป็นจำนวนเฉพาะ
ก. 4
ข. 6
ค. 7
ง. 9

3. จงอธิบายวัฏจักรของน้ำ (5 คะแนน)
แนวคำตอบ: การระเหย การควบแน่น และฝน
`;

test("teacher imports questions, builds and submits an exam; admin returns it, then approves; student sees the schedule", async ({ browser }) => {
  test.setTimeout(180_000);
  const [teacherUser, adminUser, studentUser] = await Promise.all([
    createTestUser("teacher"), createTestUser("academic_admin"), createTestUser("student"),
  ]);
  const subjectName = `วิทยาศาสตร์ ${unique()}`;
  const subjectId = await createSubject(subjectName);
  const classroomId = await createClassroom([studentUser]);
  const classroomName = await withPg(async (db) => (await db.query("select name from public.classrooms where id = $1", [classroomId])).rows[0].name as string);
  const title = `สอบกลางภาค ${unique()}`;

  const teacher = await pageFor(browser, teacherUser);
  const admin = await pageFor(browser, adminUser);
  const student = await pageFor(browser, studentUser);

  // ---- Teacher creates the exam
  await teacher.goto("/teacher/exams");
  await teacher.getByRole("link", { name: "สร้างข้อสอบใหม่" }).click();
  await teacher.getByLabel("ชื่อข้อสอบ").fill(title);
  await teacher.getByLabel("รายวิชา").selectOption(subjectId);
  await teacher.getByRole("button", { name: "สร้างและไปต่อ" }).click();
  await expect(teacher).toHaveURL(/\/teacher\/exams\/[0-9a-f-]{36}$/);
  const examId = teacher.url().split("/").pop()!;
  await expect(teacher.getByRole("navigation", { name: "ขั้นตอนการสร้างข้อสอบ" })).toBeVisible();

  // ---- Import by pasting text, straight into this exam
  await teacher.goto(`/teacher/questions/import?exam_id=${examId}`);
  await teacher.getByLabel("รายวิชา").selectOption(subjectId);
  await teacher.getByLabel("ข้อความข้อสอบ").fill(PASTED);
  await teacher.getByRole("button", { name: "ตรวจสอบข้อสอบ" }).click();

  // Preview: three questions, one needs fixing, the heading line is reported, nothing saved yet.
  const q2 = teacher.getByRole("region", { name: "ข้อ 2", exact: true }).or(teacher.getByRole("group", { name: "ข้อ 2", exact: true }));
  await expect(q2).toBeVisible();
  await expect(teacher.getByText("บรรทัดที่ 1: ข้อสอบกลางภาค")).toBeVisible(); // the line that was not imported
  await expect(q2.getByRole("list", { name: "ปัญหาที่พบในข้อ 2" })).toBeVisible();
  const save = teacher.getByRole("button", { name: /^บันทึก \d+ ข้อเข้าคลัง$/ });
  await expect(save).toBeDisabled();
  expect(await withPg(async (db) => (await db.query("select count(*)::int n from public.questions where owner_id = $1", [teacherUser.id])).rows[0].n)).toBe(0);
  await shot(teacher, "01-import-preview");

  // Fix the missing answer key, then save.
  await q2.getByRole("radio", { name: "เฉลย ตัวเลือก ค" }).check();
  await expect(save).toBeEnabled();
  await expect(save).toHaveText("บันทึก 3 ข้อเข้าคลัง");
  await save.click();
  await teacher.getByRole("dialog").getByRole("button", { name: "บันทึก", exact: true }).click();
  const result = teacher.getByRole("region", { name: "ผลการนำเข้า" });
  await expect(result).toContainText("บันทึกข้อสอบ 3 ข้อเข้าคลังแล้ว");
  await shot(teacher, "02-import-result");

  // ---- Builder: the paper has the three questions; check the key; set classroom and time
  await teacher.goto(`/teacher/exams/${examId}`);
  const steps = teacher.getByRole("navigation", { name: "ขั้นตอนการสร้างข้อสอบ" });
  await steps.getByRole("button", { name: /เลือกข้อสอบ/ }).click();
  await expect(teacher.getByText("เมืองหลวงของประเทศไทยคือเมืองใด").first()).toBeVisible();
  await shot(teacher, "03-builder-questions");

  await steps.getByRole("button", { name: /ตรวจเฉลย/ }).click();
  await expect(teacher.getByText("กรุงเทพมหานคร").first()).toBeVisible();
  await teacher.getByLabel("ฉันตรวจเฉลยครบทุกข้อแล้ว").check();
  await shot(teacher, "04-builder-key");

  await steps.getByRole("button", { name: /ห้องเรียนและเวลา/ }).click();
  await teacher.getByRole("checkbox", { name: new RegExp(classroomName) }).check();
  await teacher.getByLabel("เวลาเปิดสอบ").fill(localInput(60));
  await teacher.getByLabel("เวลาปิดสอบ").fill(localInput(180));
  await teacher.getByLabel("เวลาทำข้อสอบ (นาที)").fill("60");
  await teacher.getByRole("button", { name: "บันทึกและไปต่อ" }).click();

  const submit = teacher.getByRole("button", { name: "ส่งขออนุมัติ", exact: true });
  await expect(submit).toBeEnabled();
  await shot(teacher, "05-builder-submit");
  await submit.click();
  await teacher.getByRole("button", { name: "ยืนยันการส่ง" }).click();
  await expect(teacher.getByRole("status").filter({ hasText: "รอฝ่ายวิชาการอนุมัติ" })).toBeVisible();
  await shot(teacher, "06-pending");

  // Not visible to the student before approval.
  await student.goto("/student");
  await expect(student.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(student.getByText(title)).toHaveCount(0);

  // ---- Admin returns it with a reason
  await admin.goto("/admin/exams");
  await expect(admin.getByRole("tab", { name: /รออนุมัติ/ })).toHaveAttribute("aria-selected", "true");
  await admin.getByRole("row").filter({ hasText: title }).getByRole("link", { name: "ตรวจและพิจารณา" }).click();
  await expect(admin).toHaveURL(new RegExp(`/admin/exams/${examId}$`));
  await expect(admin.getByText("เมืองหลวงของประเทศไทยคือเมืองใด")).toBeVisible();
  await shot(admin, "07-admin-review");
  await admin.getByRole("button", { name: "ส่งกลับให้ครูแก้ไข" }).click();
  const dialog = admin.getByRole("dialog");
  const confirmReturn = dialog.locator("button[type=submit]");
  await expect(confirmReturn).toBeDisabled();
  await dialog.getByLabel("เหตุผลที่ส่งกลับ").fill("ข้อ 3 ควรมีเกณฑ์การให้คะแนน");
  await confirmReturn.click();
  await expect(admin.getByText("ส่งกลับให้แก้ไข").first()).toBeVisible();
  await expect(admin.getByRole("button", { name: "อนุมัติข้อสอบ" })).toHaveCount(0);

  // ---- Teacher sees the reason, resubmits
  await teacher.reload();
  await expect(teacher.getByText("ข้อ 3 ควรมีเกณฑ์การให้คะแนน").first()).toBeVisible();
  await shot(teacher, "08-returned");
  await steps.getByRole("button", { name: /ตรวจเฉลย/ }).click();
  await teacher.getByLabel("ฉันตรวจเฉลยครบทุกข้อแล้ว").check();
  await steps.getByRole("button", { name: /ตรวจทานและส่งขออนุมัติ/ }).click();
  await submit.click();
  await teacher.getByRole("button", { name: "ยืนยันการส่ง" }).click();
  await expect(teacher.getByRole("status").filter({ hasText: "รอฝ่ายวิชาการอนุมัติ" })).toBeVisible();

  // ---- Admin approves version 2
  await admin.reload();
  await expect(admin.getByText(/เวอร์ชัน 2/).first()).toBeVisible();
  await admin.getByRole("button", { name: "อนุมัติข้อสอบ" }).click();
  await admin.getByRole("button", { name: "ยืนยันอนุมัติ" }).click();
  await expect(admin.getByText("อนุมัติแล้ว").first()).toBeVisible();
  await shot(admin, "09-approved");

  // ---- Student now sees the schedule, and no question content
  await student.reload();
  const card = student.getByRole("article").filter({ hasText: title });
  await expect(card).toBeVisible();
  await expect(card).toContainText(subjectName);
  await expect(student.getByText("เมืองหลวงของประเทศไทย")).toHaveCount(0);
  await expect(card).toContainText("ยังไม่ถึงเวลาสอบ");
  await expect(card.getByRole("link")).toHaveCount(0); // the exam engine is not built yet: no way in
  await shot(student, "10-student-schedule");

  // ---- Teacher withdraws the approval: the student no longer sees it
  await teacher.reload();
  await teacher.getByRole("button", { name: "ถอนกลับมาแก้ไข" }).click();
  await teacher.getByRole("button", { name: "ยืนยันถอนกลับ" }).click();
  await expect(steps).toBeVisible();
  await student.reload();
  await expect(student.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(student.getByText(title)).toHaveCount(0);

  const versions = await withPg(async (db) => (await db.query("select version_no, status from public.exam_versions where exam_id = $1 order by version_no", [examId])).rows);
  expect(versions).toEqual([{ version_no: 1, status: "returned" }, { version_no: 2, status: "withdrawn" }]);
});
