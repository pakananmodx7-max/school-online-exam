import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { Browser, loggedIn } from "../helpers/http";
import { createTestUser, unique, withPg, type TestUser } from "../helpers/supabase";

let admin: TestUser;
let browser: Browser;

beforeAll(async () => {
  admin = await createTestUser("academic_admin");
  browser = await loggedIn(admin);
});

async function xlsx(rows: (string | number)[][], header = ["student_code", "full_name", "classroom", "grade_level"]) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("students");
  sheet.addRow(header);
  for (const row of rows) sheet.addRow(row);
  const form = new FormData();
  form.set(
    "file",
    new File([await workbook.xlsx.writeBuffer()], "roster.xlsx", {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  return form;
}

describe("user management", () => {
  it("creates a teacher who must change the temporary password", async () => {
    const email = `${unique("t")}@test.invalid`;
    const created = await browser.request("/api/admin/users", { json: { role: "teacher", full_name: "ครู ทดสอบ", email } });
    expect(created.status).toBe(201);
    const { id, temporary_password } = (await created.json()).data;
    expect(temporary_password).toMatch(/^[A-Za-z0-9]{10}$/);

    const login = await new Browser().login({ identifier: email, password: temporary_password });
    expect(login.status).toBe(200);
    expect((await login.json()).data).toMatchObject({ role: "teacher", must_change_password: true });

    // The audit row names the admin as the actor.
    const audit = await withPg((db) =>
      db.query(`select actor_id, action from public.audit_logs where entity_type = 'profiles' and entity_id = $1`, [id]),
    );
    expect(audit.rows).toEqual([{ actor_id: admin.id, action: "profiles.insert" }]);

    const duplicate = await browser.request("/api/admin/users", { json: { role: "teacher", full_name: "x", email } });
    expect(duplicate.status).toBe(409);
  });

  it("creates a student in a classroom; the student signs in with the code", async () => {
    const classroom = await (
      await browser.request("/api/admin/classrooms", { json: { name: unique("ม.4/"), grade_level: "ม.4", academic_year: 2569 } })
    ).json();
    const code = unique("S").toUpperCase();
    const created = await browser.request("/api/admin/users", {
      json: { role: "student", full_name: "นักเรียน ทดสอบ", student_code: code, classroom_id: classroom.data.id },
    });
    expect(created.status).toBe(201);
    const { temporary_password } = (await created.json()).data;

    expect((await new Browser().login({ identifier: code.toLowerCase(), password: temporary_password })).status).toBe(200);

    const list = await (await browser.request(`/api/admin/users?classroom_id=${classroom.data.id}`)).json();
    expect(list.data.total).toBe(1);
    expect(list.data.items[0]).toMatchObject({ student_code: code, email: null, role: "student" });
    expect(JSON.stringify(list.data)).not.toContain(temporary_password);
  });

  it("rejects invalid input", async () => {
    const bad = [
      { role: "student", full_name: "x", student_code: "a b" },
      { role: "teacher", full_name: "x", email: "not-an-email" },
      { role: "superuser", full_name: "x", email: "a@b.co" },
      { role: "student", full_name: "", student_code: "ABC123" },
    ];
    for (const json of bad) {
      expect((await browser.request("/api/admin/users", { json })).status).toBe(400);
    }
  });

  it("resets a password: old one stops working, user must change the new one", async () => {
    const target = await createTestUser("student");
    const reset = await browser.request(`/api/admin/users/${target.id}/reset-password`, { method: "POST" });
    expect(reset.status).toBe(200);
    const { temporary_password } = (await reset.json()).data;

    expect((await new Browser().login(target)).status).toBe(401);
    const login = await new Browser().login({ identifier: target.identifier, password: temporary_password });
    expect((await login.json()).data.must_change_password).toBe(true);

    const audit = await withPg((db) =>
      db.query(`select actor_id from public.audit_logs where action = 'auth.password_reset' and entity_id = $1`, [target.id]),
    );
    expect(audit.rows).toEqual([{ actor_id: admin.id }]);
  });

  it("deactivates and reactivates a user", async () => {
    const target = await createTestUser("teacher");
    const session = await loggedIn(target);

    const off = await browser.request(`/api/admin/users/${target.id}`, { method: "PATCH", json: { is_active: false } });
    expect(off.status).toBe(200);
    expect((await session.request("/api/auth/me")).status).toBe(401);
    expect((await new Browser().login(target)).status).toBe(401);

    const on = await browser.request(`/api/admin/users/${target.id}`, { method: "PATCH", json: { is_active: true } });
    expect(on.status).toBe(200);
    expect((await new Browser().login(target)).status).toBe(200);
  });

  it("an admin cannot deactivate or demote themselves", async () => {
    const off = await browser.request(`/api/admin/users/${admin.id}`, { method: "PATCH", json: { is_active: false } });
    expect(off.status).toBe(400);
    const demote = await browser.request(`/api/admin/users/${admin.id}`, { method: "PATCH", json: { role: "teacher" } });
    expect(demote.status).toBe(400);
  });

  it("a student cannot be given a staff role", async () => {
    const target = await createTestUser("student");
    const response = await browser.request(`/api/admin/users/${target.id}`, { method: "PATCH", json: { role: "teacher" } });
    expect(response.status).toBe(400);
  });

  it("search input cannot inject filter syntax", async () => {
    const response = await browser.request(`/api/admin/users?q=${encodeURIComponent("x%,role.eq.academic_admin)")}`);
    expect(response.status).toBe(200);
    expect((await response.json()).data.items).toEqual([]);
  });
});

describe("roster import", () => {
  it("validates without writing, then imports in an idempotent way", async () => {
    const tag = unique().toUpperCase();
    const room = `ม.5/${tag}`;
    const good = [
      [`A${tag}`, "เด็กชาย หนึ่ง", room, "ม.5"],
      [`B${tag}`, "เด็กหญิง สอง", room, "ม.5"],
    ];
    const form = await xlsx([
      ...good,
      [`A${tag}`, "ซ้ำ", room, "ม.5"], // duplicate code
      ["bad code!", "รหัสผิด", room, "ม.5"], // invalid code
      [`C${tag}`, "", room, "ม.5"], // missing name
    ]);

    const validated = await browser.request("/api/admin/users/import/validate", { form });
    expect(validated.status).toBe(200);
    const report = (await validated.json()).data;
    expect(report.total_rows).toBe(5);
    expect(report.valid_rows).toBe(2);
    expect(report.errors.map((e: { row: number }) => e.row).sort()).toEqual([4, 5, 6]);
    expect(report.rows.every((r: { exists: boolean }) => r.exists === false)).toBe(true);

    // Dry run wrote nothing.
    const none = await withPg((db) => db.query(`select 1 from public.profiles where student_code = any($1)`, [[`A${tag}`, `B${tag}`]]));
    expect(none.rowCount).toBe(0);

    const rows = report.rows.map((row: Record<string, unknown>) => ({ ...row, exists: undefined }));
    const committed = await browser.request("/api/admin/users/import/commit", { json: { academic_year: 2569, rows } });
    expect(committed.status).toBe(200);
    const results = (await committed.json()).data.results;
    expect(results.map((r: { status: string }) => r.status)).toEqual(["created", "created"]);

    // Imported students can sign in and are in the classroom.
    const login = await new Browser().login({ identifier: `A${tag}`, password: results[0].temporary_password });
    expect(login.status).toBe(200);
    const members = await withPg((db) =>
      db.query(
        `select count(*)::int as n from public.classroom_students cs
           join public.classrooms c on c.id = cs.classroom_id where c.name = $1 and c.academic_year = 2569`,
        [room],
      ),
    );
    expect(members.rows[0].n).toBe(2);

    // Sending the same batch again creates nothing and returns no passwords.
    const again = await browser.request("/api/admin/users/import/commit", { json: { academic_year: 2569, rows } });
    const repeat = (await again.json()).data.results;
    expect(repeat).toEqual([
      { student_code: `A${tag}`, status: "exists" },
      { student_code: `B${tag}`, status: "exists" },
    ]);
    const count = await withPg((db) => db.query(`select count(*)::int as n from public.profiles where student_code = any($1)`, [[`A${tag}`, `B${tag}`]]));
    expect(count.rows[0].n).toBe(2);

    // Moving to another classroom in the same year replaces the membership.
    const moved = await browser.request("/api/admin/users/import/commit", {
      json: { academic_year: 2569, rows: [{ ...rows[0], classroom: `ม.5/X${tag}` }] },
    });
    expect(moved.status).toBe(200);
    const membership = await withPg((db) =>
      db.query(
        `select c.name from public.classroom_students cs
           join public.classrooms c on c.id = cs.classroom_id
           join public.profiles p on p.id = cs.student_id where p.student_code = $1`,
        [`A${tag}`],
      ),
    );
    expect(membership.rows).toEqual([{ name: `ม.5/X${tag}` }]);
  });

  it("accepts Thai column headers", async () => {
    const tag = unique().toUpperCase();
    const form = await xlsx([[`D${tag}`, "ชื่อ ไทย", "ม.1/1", "ม.1"]], ["รหัสนักเรียน", "ชื่อ-นามสกุล", "ห้อง", "ระดับชั้น"]);
    const report = (await (await browser.request("/api/admin/users/import/validate", { form })).json()).data;
    expect(report.valid_rows).toBe(1);
  });

  it("reports missing columns and unreadable files", async () => {
    const missing = await xlsx([["x", "y"]], ["student_code", "full_name"]);
    const report = (await (await browser.request("/api/admin/users/import/validate", { form: missing })).json()).data;
    expect(report.valid_rows).toBe(0);
    expect(report.errors.length).toBe(2);

    const junk = new FormData();
    junk.set("file", new File([new Uint8Array([1, 2, 3, 4])], "roster.xlsx"));
    expect((await browser.request("/api/admin/users/import/validate", { form: junk })).status).toBe(400);

    const wrongType = new FormData();
    wrongType.set("file", new File(["a,b"], "roster.csv"));
    expect((await browser.request("/api/admin/users/import/validate", { form: wrongType })).status).toBe(400);
  });

  it("limits a commit batch to 50 rows", async () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ student_code: `Q${i}${unique()}`.slice(0, 12), full_name: "x", classroom: "1", grade_level: "1" }));
    const response = await browser.request("/api/admin/users/import/commit", { json: { academic_year: 2569, rows } });
    expect(response.status).toBe(400);
  });

  it("serves the template to admins", async () => {
    const response = await browser.request("/api/admin/users/import/template");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("spreadsheetml");
  });
});

describe("classrooms and subjects", () => {
  it("full classroom lifecycle", async () => {
    const name = unique("ห้อง");
    const created = await (await browser.request("/api/admin/classrooms", { json: { name, grade_level: "ม.1", academic_year: 2569 } })).json();
    const id = created.data.id;

    const duplicate = await browser.request("/api/admin/classrooms", { json: { name, grade_level: "ม.1", academic_year: 2569 } });
    expect(duplicate.status).toBe(409);

    const student = await createTestUser("student");
    const add = await browser.request(`/api/admin/classrooms/${id}/students`, { method: "PUT", json: { add: [student.id], remove: [] } });
    expect(add.status).toBe(200);
    const members = await (await browser.request(`/api/admin/classrooms/${id}/students`)).json();
    expect(members.data.items.map((m: { id: string }) => m.id)).toEqual([student.id]);

    const list = await (await browser.request("/api/admin/classrooms")).json();
    expect(list.data.items.find((c: { id: string }) => c.id === id).student_count).toBe(1);

    const renamed = await browser.request(`/api/admin/classrooms/${id}`, { method: "PATCH", json: { name: `${name}b`, grade_level: "ม.1", academic_year: 2569 } });
    expect(renamed.status).toBe(200);

    expect((await browser.request(`/api/admin/classrooms/${id}`, { method: "DELETE" })).status).toBe(200);
    expect((await browser.request(`/api/admin/classrooms/${id}`, { method: "DELETE" })).status).toBe(404);
  });

  it("full subject lifecycle", async () => {
    const code = unique("S").toUpperCase();
    const created = await browser.request("/api/admin/subjects", { json: { code, name: "คณิตศาสตร์" } });
    expect(created.status).toBe(201);
    const id = (await created.json()).data.id;
    expect((await browser.request("/api/admin/subjects", { json: { code, name: "ซ้ำ" } })).status).toBe(409);
    expect((await browser.request("/api/admin/subjects", { json: { code: "bad code", name: "x" } })).status).toBe(400);
    const updated = await browser.request(`/api/admin/subjects/${id}`, { method: "PATCH", json: { code, name: "คณิต", is_active: false } });
    expect((await updated.json()).data).toMatchObject({ name: "คณิต", is_active: false });
    expect((await browser.request(`/api/admin/subjects/${id}`, { method: "DELETE" })).status).toBe(200);
  });

  it("rejects malformed ids", async () => {
    expect((await browser.request("/api/admin/subjects/not-a-uuid", { method: "DELETE" })).status).toBe(400);
  });
});
