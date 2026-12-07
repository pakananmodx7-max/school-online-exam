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

const PAGES = {
  academic_admin: ["/admin", "/admin/users", "/admin/users/import", "/admin/classrooms", "/admin/subjects", "/teacher", "/change-password"],
  teacher: ["/teacher", "/change-password"],
  student: ["/student", "/change-password"],
} as const;

const shots = process.env.E2E_SCREENSHOT_DIR;
const users = {} as Record<keyof typeof PAGES, TestUser>;

test.beforeAll(async () => {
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
    await db.query(`insert into public.classroom_students values ($1, $2)`, [room.rows[0].id, users.student.id]);
    await db.query(`insert into public.subjects (code, name) values ($1, $2)`, [
      unique("R").toUpperCase().slice(0, 12),
      "วิทยาศาสตร์และเทคโนโลยีเพื่อการพัฒนาคุณภาพชีวิตอย่างยั่งยืนในศตวรรษที่ยี่สิบเอ็ด",
    ]);
    await db.query(`update public.profiles set full_name = $2 where id = $1`, [
      users.student.id,
      "เด็กชายกิตติพัฒน์วรเมธ ศรีสุวรรณวัฒนาพงศ์ไพบูลย์",
    ]);
  });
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
