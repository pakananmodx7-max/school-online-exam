import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { createTestUser, unique, withPg } from "../helpers/supabase";

const shots = process.env.E2E_SCREENSHOT_DIR;
async function shot(page: Page, name: string) {
  if (shots) await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
}

async function login(page: Page, identifier: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("รหัสนักเรียน หรือ อีเมล").fill(identifier);
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill(password);
  await page.getByRole("button", { name: "เข้าสู่ระบบ" }).click();
}

test("admin signs in, must change password, imports a roster; a student then signs in", async ({ page, browser }) => {
  const admin = await createTestUser("academic_admin", { mustChangePassword: true });
  const newPassword = `New-${unique()}-pw`;

  // Wrong password shows an error and stays on the form.
  await login(page, admin.identifier, "wrong-password");
  await expect(page.locator("form [role=alert]")).toHaveText("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง");
  await shot(page, "01-login-error");

  // Temporary password forces the change-password page, whatever URL is asked for.
  await login(page, admin.identifier, admin.password);
  await expect(page).toHaveURL(/\/change-password$/);
  await page.goto("/admin/users");
  await expect(page).toHaveURL(/\/change-password$/);
  await page.getByLabel("รหัสผ่านปัจจุบัน").fill(admin.password);
  await page.getByLabel("รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)").fill(newPassword);
  await page.getByLabel("ยืนยันรหัสผ่านใหม่").fill(newPassword);
  await page.getByRole("button", { name: "บันทึกรหัสผ่านใหม่" }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByTestId("current-user")).toContainText(admin.fullName);
  await shot(page, "02-admin-home");

  // No session token is readable by page scripts.
  expect(await page.evaluate(() => document.cookie)).not.toContain("auth-token");
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).toBe("{}");

  // Subject CRUD through the UI.
  const subjectCode = unique("E2E").toUpperCase().slice(0, 12);
  await page.goto("/admin/subjects");
  await page.getByLabel("รหัสวิชา").first().fill(subjectCode);
  await page.getByLabel("ชื่อวิชา").first().fill("วิชาทดสอบ");
  await page.locator("form button[type=submit]").first().click();
  await expect(page.getByRole("cell", { name: subjectCode })).toBeVisible();
  await shot(page, "03-subjects");

  // Roster import through the UI.
  const tag = unique().toUpperCase();
  const codes = [`E${tag}1`, `E${tag}2`, `E${tag}3`];
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("students");
  sheet.addRow(["รหัสนักเรียน", "ชื่อ-นามสกุล", "ห้อง", "ระดับชั้น"]);
  codes.forEach((code, i) => sheet.addRow([code, `นักเรียน ทดสอบ ${i + 1}`, `ม.6/${tag}`, "ม.6"]));
  sheet.addRow(["bad code!", "รหัสผิด", `ม.6/${tag}`, "ม.6"]);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "roster-")), "roster.xlsx");
  await workbook.xlsx.writeFile(file);

  await page.goto("/admin/users/import");
  await page.locator("input[type=file]").setInputFiles(file);
  await page.locator("form button[type=submit]").click();
  await expect(page.getByRole("heading", { name: "ผลการตรวจสอบ" })).toBeVisible();
  await shot(page, "04-import-validated");
  await page.getByRole("button", { name: /นำเข้า 3 รายการ/ }).click();
  await expect(page.getByRole("heading", { name: "การนำเข้า" })).toBeVisible();
  const results = page.getByRole("region", { name: "ผลการนำเข้า" });
  await expect(results.getByText("สร้างแล้ว 3 · มีบัญชีแล้ว 0 · ผิดพลาด 0")).toBeVisible();
  await shot(page, "05-import-done");

  const created = await withPg((db) =>
    db.query(`select student_code from public.profiles where student_code = any($1) order by 1`, [codes]),
  );
  expect(created.rows.map((r) => r.student_code)).toEqual(codes);

  // The temporary password shown on the page lets the student in.
  const row = results.getByRole("row").filter({ hasText: codes[0] });
  const cells = await row.getByRole("cell").allTextContents();
  const password = cells.map((c) => c.trim()).find((c) => /^[A-Za-z0-9]{10}$/.test(c) && c !== codes[0]);
  expect(password, `temporary password cell in ${JSON.stringify(cells)}`).toBeTruthy();

  await page.goto("/admin/users");
  // The list is paged, so look the student up instead of expecting them on the first page.
  await page.getByLabel("ค้นหา (ชื่อ รหัส หรืออีเมล)").fill(codes[0]);
  await expect(page.getByRole("cell", { name: codes[0] })).toBeVisible();
  await shot(page, "06-users");

  const studentContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  await login(studentPage, codes[0], password!);
  await expect(studentPage).toHaveURL(/\/change-password$/);
  await studentPage.getByLabel("รหัสผ่านปัจจุบัน").fill(password!);
  await studentPage.getByLabel("รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)").fill(newPassword);
  await studentPage.getByLabel("ยืนยันรหัสผ่านใหม่").fill(newPassword);
  await studentPage.getByRole("button", { name: "บันทึกรหัสผ่านใหม่" }).click();
  await expect(studentPage).toHaveURL(/\/student$/);
  await expect(studentPage.getByText(`ม.6/${tag}`)).toBeVisible();
  await shot(studentPage, "07-student-home");

  // A student is sent back to their own area from staff pages.
  await studentPage.goto("/admin/users");
  await expect(studentPage).toHaveURL(/\/student$/);
  await studentPage.goto("/teacher");
  await expect(studentPage).toHaveURL(/\/student$/);

  // Sign out ends the session.
  await studentPage.getByRole("button", { name: "ออกจากระบบ" }).click();
  await expect(studentPage).toHaveURL(/\/login$/);
  await studentPage.goto("/student");
  await expect(studentPage).toHaveURL(/\/login$/);
  await studentContext.close();
});
