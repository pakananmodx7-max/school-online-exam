import { beforeAll, describe, expect, it } from "vitest";
import { createClassroom, createSubject, json, openExam } from "../helpers/fixtures";
import { Browser, loggedIn } from "../helpers/http";
import { createTestUser, withPg, type TestUser } from "../helpers/supabase";

/** Day 4 through the app's own API: grading, publication, results, device checks, and who is refused. */

let admin: Browser, owner: Browser, grader: Browser, outsider: Browser, student: Browser, classmate: Browser;
let studentUser: TestUser, graderUser: TestUser;
let exam: Awaited<ReturnType<typeof openExam>>;
let attemptId: string, essayItemId: string;
const anonymous = new Browser();

const post = async (b: Browser, path: string, body: unknown = {}) => json(await b.request(path, { method: "POST", json: body }));
const put = async (b: Browser, path: string, body: unknown = {}) => json(await b.request(path, { method: "PUT", json: body }));
const get = async (b: Browser, path: string) => json(await b.request(path));
const uuid = () => crypto.randomUUID();
const chromebook = "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const check = { fullscreen_ok: true, visibility_ok: true, storage_ok: true, connection_ok: true, latency_ms: 120, clock_skew_seconds: 1, screen: "1366x768", touch_points: 0 };

beforeAll(async () => {
  const [a, t, g, o, s, c] = await Promise.all([
    createTestUser("academic_admin"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("teacher"),
    createTestUser("student"), createTestUser("student"),
  ]);
  studentUser = s;
  graderUser = g;
  [admin, owner, grader, outsider, student, classmate] = await Promise.all([a, t, g, o, s, c].map((u) => loggedIn(u)));
  exam = await openExam(owner, admin, await createSubject(), await createClassroom([s, c]));
  expect((await put(owner, `/api/teacher/exams/${exam.id}/staff`, { staff: [{ teacher_id: graderUser.id, duty: "grader" }] })).status).toBe(200);

  // The student answers everything and submits.
  const started = (await post(student, `/api/student/exams/${exam.id}/attempt`)).data;
  attemptId = started.attempt_id;
  const paper = (await json(await student.request(`/api/student/attempts/${attemptId}`, { headers: { "x-exam-session": started.session_id } }))).data;
  const answers = paper.items.map((i: { id: string; type: string; options: { id: string }[] }) =>
    i.type === "mcq" ? { item_id: i.id, option_id: i.options[0].id, seq: 1 } : { item_id: i.id, text: "คำตอบอัตนัยผ่าน API", seq: 1 });
  essayItemId = paper.items.find((i: { type: string }) => i.type === "essay").id;
  expect((await post(student, `/api/student/attempts/${attemptId}/sync`, { session_id: started.session_id, answers })).data.ok).toBe(true);
  expect((await post(student, `/api/student/attempts/${attemptId}/submit`, { session_id: started.session_id, idempotency_key: uuid() })).data.status).toBe("submitted");
});

describe("device check", () => {
  it("the server names browser and system from the request, stores the check, and staff see it on the readiness view", async () => {
    const saved = await json(await student.request("/api/student/device-checks", { method: "POST", json: { ...check, exam_id: exam.id }, headers: { "user-agent": chromebook } }));
    expect(saved.status).toBe(201);
    expect(saved.data).toMatchObject({ ready: true, browser: "Chrome 140", os: "ChromeOS", device_type: "desktop" });

    // A phone is recorded as not ready whatever the page claims: what the page says about its own device is ignored.
    const phone = await json(await classmate.request("/api/student/device-checks", {
      method: "POST", json: { ...check, exam_id: exam.id, browser: "Chrome 999", os: "Windows", device_type: "desktop", ready: true }, headers: { "user-agent": iphone },
    }));
    expect(phone.status).toBe(201);
    expect(phone.data).toMatchObject({ ready: false, device_type: "phone", os: "iOS 18.1", browser: "Safari 18" });

    const view = await get(owner, `/api/teacher/exams/${exam.id}/readiness`);
    expect(view.status).toBe(200);
    expect(view.data.counts).toEqual({ assigned: 2, ready: 1, needs_fix: 1, not_checked: 0 });
    const mine = view.data.students.find((r: { student_id: string }) => r.student_id === studentUser.id);
    expect(mine).toMatchObject({ state: "ready", check: { browser: "Chrome 140", os: "ChromeOS", fullscreen_ok: true, connection_ok: true, latency_ms: 120 } });
  });

  it("bad bodies are refused", async () => {
    for (const body of [{}, { ...check, latency_ms: -1 }, { ...check, screen: "<script>" }, { ...check, exam_id: "nope" }]) {
      expect((await post(student, "/api/student/device-checks", body)).status).toBe(400);
    }
    expect((await post(student, "/api/student/device-checks", { ...check, exam_id: uuid() })).status).toBe(404);
  });
});

describe("grading and publication", () => {
  it("the grader sees the student, saves a score, and the totals follow", async () => {
    const overview = await get(grader, `/api/teacher/exams/${exam.id}/grading`);
    expect(overview.status).toBe(200);
    const row = overview.data.students.find((r: { student_id: string }) => r.student_id === studentUser.id);
    expect(row).toMatchObject({ full_name: studentUser.fullName, grading: "pending", attempt_id: attemptId, is_final: false });

    const one = await get(grader, `/api/teacher/attempts/${attemptId}/grading`);
    expect(one.data.items[0]).toMatchObject({ item_id: essayItemId, answer: "คำตอบอัตนัยผ่าน API", max_points: 5 });

    expect((await put(grader, `/api/teacher/attempts/${attemptId}/grades/${essayItemId}`, { points: 7 })).status).toBe(400);
    expect((await put(grader, `/api/teacher/attempts/${attemptId}/grades/${essayItemId}`, { points: 2.123 })).status).toBe(400);
    expect((await put(grader, `/api/teacher/attempts/${attemptId}/grades/${essayItemId}`, { points: "5" })).status).toBe(400);
    const saved = await put(grader, `/api/teacher/attempts/${attemptId}/grades/${essayItemId}`, { points: 4, feedback: "ตอบตรงประเด็น" });
    expect(saved.status).toBe(200);
    expect(saved.data).toMatchObject({ essay_score: 4, essay_graded: 1, is_final: true });
  });

  it("results stay hidden until the exam is over and the owner releases them; the response never carries a key", async () => {
    expect((await get(student, `/api/student/exams/${exam.id}/result`)).data).toMatchObject({ available: false, why: "NOT_RELEASED" });
    const early = await post(owner, `/api/teacher/exams/${exam.id}/results`, { action: "release", visibility: "per_item" });
    expect(early.status).toBe(409);
    expect(early.error.details.reason).toBe("RESULT_EXAM_STILL_OPEN");
    expect((await post(grader, `/api/teacher/exams/${exam.id}/results`, { action: "release" })).status).toBe(403);
    expect((await post(owner, `/api/teacher/exams/${exam.id}/results`, { action: "now" })).status).toBe(400);

    expect((await post(owner, `/api/teacher/exams/${exam.id}/close`)).status).toBe(200);
    const released = await post(owner, `/api/teacher/exams/${exam.id}/results`, { action: "release", visibility: "per_item" });
    expect(released.status).toBe(200);
    expect(released.data).toMatchObject({ results_visible: true, result_visibility: "per_item" });

    const response = await student.request(`/api/student/exams/${exam.id}/result`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(text).not.toMatch(/correct|is_correct|model_answer|rubric|แนวคำตอบลับ|เกณฑ์ลับ|option/);
    const result = JSON.parse(text).data;
    expect(result).toMatchObject({ available: true, is_final: true, essay_score: 4, total_points: 8 });
    expect(result.score).toBe(result.auto_score + 4);
    expect(result.items).toHaveLength(3);
    expect((await get(student, "/api/student/exams")).data.items.find((x: { id: string }) => x.id === exam.id).result_available).toBe(true);

    // The classmate never started: there is no result to open.
    expect((await get(classmate, `/api/student/exams/${exam.id}/result`)).status).toBe(404);
  });

  it("the audit log has the grade and the release", async () => {
    const rows = await withPg(async (db) => (await db.query(
      "select action from public.audit_logs where (entity_id = $1 and action = 'grade.essay') or (entity_id = $2 and action = 'exam.results_release')", [attemptId, exam.id])).rows);
    expect(rows.map((r) => r.action).sort()).toEqual(["exam.results_release", "grade.essay"]);
  });
});

describe("who is refused", () => {
  const staffRoutes: [string, string, unknown?][] = [
    ["GET", "/api/teacher/exams/{exam}/grading"],
    ["GET", "/api/teacher/exams/{exam}/readiness"],
    ["GET", "/api/teacher/attempts/{attempt}/grading"],
    ["PUT", "/api/teacher/attempts/{attempt}/grades/{item}", { points: 5 }],
    ["POST", "/api/teacher/exams/{exam}/results", { action: "hide" }],
  ];
  const studentRoutes: [string, string, unknown?][] = [
    ["GET", "/api/student/exams/{exam}/result"],
    ["POST", "/api/student/device-checks", check],
  ];
  const fill = (path: string) => path.replace("{exam}", exam.id).replace("{attempt}", attemptId).replace("{item}", essayItemId);
  const call = (b: Browser, [method, path, body]: [string, string, unknown?]) =>
    b.request(fill(path), method === "GET" ? {} : { method, json: body ?? {} });

  it.each(staffRoutes)("%s %s: anonymous 401, student 403, a teacher outside the exam 403 or 404", async (...route) => {
    expect((await call(anonymous, route)).status).toBe(401);
    expect((await call(student, route)).status).toBe(403);
    expect([403, 404]).toContain((await call(outsider, route)).status);
  });

  it.each(studentRoutes)("%s %s: anonymous 401, staff 403", async (...route) => {
    expect((await call(anonymous, route)).status).toBe(401);
    expect((await call(owner, route)).status).toBe(403);
    expect((await call(admin, route)).status).toBe(403);
  });

  it("state-changing routes refuse a request from another origin", async () => {
    const forged = await grader.request(fill("/api/teacher/attempts/{attempt}/grades/{item}"), { method: "PUT", json: { points: 0 }, origin: "https://evil.example" });
    expect(forged.status).toBe(403);
    const forged2 = await owner.request(fill("/api/teacher/exams/{exam}/results"), { method: "POST", json: { action: "hide" }, origin: "https://evil.example" });
    expect(forged2.status).toBe(403);
    const after = await get(grader, `/api/teacher/attempts/${attemptId}/grading`);
    expect(after.data.items[0].points).toBe(4);
  });
});
