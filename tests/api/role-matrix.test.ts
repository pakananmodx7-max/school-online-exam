import { beforeAll, describe, expect, it } from "vitest";
import { Browser, location, loggedIn } from "../helpers/http";
import { createTestUser, unique, type Role } from "../helpers/supabase";

/**
 * Security test 12: each role is refused on the other roles' routes.
 * Every admin API route is listed, so adding a route without a guard fails here.
 */

const browsers = {} as Record<Role | "anonymous", Browser>;
const zero = "00000000-0000-0000-0000-000000000000";

beforeAll(async () => {
  const [admin, teacher, student] = await Promise.all([
    createTestUser("academic_admin"),
    createTestUser("teacher"),
    createTestUser("student"),
  ]);
  browsers.academic_admin = await loggedIn(admin);
  browsers.teacher = await loggedIn(teacher);
  browsers.student = await loggedIn(student);
  browsers.anonymous = new Browser();
});

describe("pages", () => {
  const cases: [Role | "anonymous", string, number, string | null][] = [
    ["anonymous", "/admin", 307, "/login"],
    ["anonymous", "/teacher", 307, "/login"],
    ["anonymous", "/student", 307, "/login"],
    ["anonymous", "/admin/users", 307, "/login"],
    ["anonymous", "/change-password", 307, "/login"],
    ["anonymous", "/login", 200, null],
    ["student", "/student", 200, null],
    ["student", "/admin", 307, "/student"],
    ["student", "/admin/users", 307, "/student"],
    ["student", "/teacher", 307, "/student"],
    ["student", "/login", 307, "/student"],
    ["teacher", "/teacher", 200, null],
    ["teacher", "/admin", 307, "/teacher"],
    ["teacher", "/admin/users/import", 307, "/teacher"],
    ["teacher", "/student", 307, "/teacher"],
    ["academic_admin", "/admin", 200, null],
    ["academic_admin", "/teacher", 200, null],
    ["academic_admin", "/student", 307, "/admin"],
  ];

  it.each(cases)("%s opening %s gets %i %s", async (who, path, status, target) => {
    const response = await browsers[who].request(path);
    expect(response.status).toBe(status);
    expect(location(response)).toBe(target);
  });
});

const policy = { max_unlocks: 0, unlock_code_ttl_seconds: 60, unlock_issuers: "admin_only", require_fullscreen: false, heartbeat_gap_action: "lock", heartbeat_gap_seconds: 30 };

describe("admin API", () => {
  const routes: [string, string, unknown?][] = [
    ["GET", "/api/admin/users"],
    ["POST", "/api/admin/users", { role: "teacher", full_name: "x", email: `${unique()}@test.invalid` }],
    ["PATCH", `/api/admin/users/${zero}`, { full_name: "x" }],
    ["POST", `/api/admin/users/${zero}/reset-password`],
    ["POST", "/api/admin/users/import/validate"],
    ["POST", "/api/admin/users/import/commit", { academic_year: 2569, rows: [{ student_code: "A1234", full_name: "x", classroom: "1", grade_level: "1" }] }],
    ["GET", "/api/admin/users/import/template"],
    ["GET", "/api/admin/classrooms"],
    ["POST", "/api/admin/classrooms", { name: unique(), grade_level: "M1", academic_year: 2569 }],
    ["PATCH", `/api/admin/classrooms/${zero}`, { name: "x", grade_level: "M1", academic_year: 2569 }],
    ["DELETE", `/api/admin/classrooms/${zero}`],
    ["GET", `/api/admin/classrooms/${zero}/students`],
    ["PUT", `/api/admin/classrooms/${zero}/students`, { add: [], remove: [] }],
    ["GET", "/api/admin/subjects"],
    ["POST", "/api/admin/subjects", { code: unique("S"), name: "x" }],
    ["PATCH", `/api/admin/subjects/${zero}`, { code: "X", name: "x" }],
    ["DELETE", `/api/admin/subjects/${zero}`],
    ["POST", `/api/admin/exams/${zero}/review`, { decision: "approve" }],
    ["GET", `/api/admin/exams/${zero}/policy`],
    ["PUT", `/api/admin/exams/${zero}/policy`, policy],
    ["GET", "/api/admin/settings/exam-policy"],
    ["PUT", "/api/admin/settings/exam-policy", policy],
  ];

  for (const [method, path, body] of routes) {
    it(`${method} ${path} refuses anonymous (401), student and teacher (403)`, async () => {
      const call = (who: Role | "anonymous") => browsers[who].request(path, { method, json: body });
      const anonymous = await call("anonymous");
      expect(anonymous.status).toBe(401);
      for (const who of ["student", "teacher"] as const) {
        const response = await call(who);
        expect(response.status).toBe(403);
        expect((await response.json()).error.code).toBe("FORBIDDEN");
      }
    });
  }

  it("nothing was created by the refused calls", async () => {
    const list = await (await browsers.academic_admin.request("/api/admin/users?q=A1234")).json();
    expect(list.data.items).toEqual([]);
  });
});

describe("teacher API", () => {
  const question = { subject_id: zero, type: "essay", stem: "x", points: 1 };
  const routes: [string, string, unknown?][] = [
    ["GET", "/api/teacher/lookups"],
    ["GET", "/api/teacher/questions"],
    ["POST", "/api/teacher/questions", question],
    ["GET", `/api/teacher/questions/${zero}`],
    ["PATCH", `/api/teacher/questions/${zero}`, question],
    ["DELETE", `/api/teacher/questions/${zero}`],
    ["POST", `/api/teacher/questions/${zero}/restore`],
    ["POST", "/api/teacher/questions/import/parse", { text: "1. x" }],
    ["POST", "/api/teacher/questions/import/commit", { subject_id: zero, questions: [question] }],
    ["GET", "/api/teacher/exams"],
    ["POST", "/api/teacher/exams", { subject_id: zero, title: "x" }],
    ["GET", `/api/teacher/exams/${zero}`],
    ["PATCH", `/api/teacher/exams/${zero}`, { subject_id: zero, title: "x" }],
    ["DELETE", `/api/teacher/exams/${zero}`],
    ["PUT", `/api/teacher/exams/${zero}/questions`, { items: [] }],
    ["PUT", `/api/teacher/exams/${zero}/classrooms`, { classroom_ids: [] }],
    ["POST", `/api/teacher/exams/${zero}/submit`],
    ["POST", `/api/teacher/exams/${zero}/reopen`],
    ["GET", `/api/teacher/exams/${zero}/versions/${zero}`],
  ];

  for (const [method, path, body] of routes) {
    it(`${method} ${path} refuses anonymous (401) and student (403)`, async () => {
      const anonymous = await browsers.anonymous.request(path, { method, json: body });
      expect(anonymous.status).toBe(401);
      const student = await browsers.student.request(path, { method, json: body });
      expect(student.status).toBe(403);
      expect((await student.json()).error.code).toBe("FORBIDDEN");
    });
  }
});

describe("student API", () => {
  it("GET /api/student/exams refuses anonymous (401), teacher and admin (403)", async () => {
    expect((await browsers.anonymous.request("/api/student/exams")).status).toBe(401);
    for (const who of ["teacher", "academic_admin"] as const) {
      expect((await browsers[who].request("/api/student/exams")).status).toBe(403);
    }
    const own = await browsers.student.request("/api/student/exams");
    expect(own.status).toBe(200);
    expect((await own.json()).data.items).toEqual([]);
  });

  it("state-changing teacher routes also refuse a request from another origin", async () => {
    const response = await browsers.teacher.request("/api/teacher/exams", { json: { subject_id: zero, title: "x" }, origin: "https://evil.example" });
    expect(response.status).toBe(403);
  });
});
