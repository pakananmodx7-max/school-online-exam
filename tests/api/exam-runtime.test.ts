import { beforeAll, describe, expect, it } from "vitest";
import { createClassroom, createSubject, json, openExam } from "../helpers/fixtures";
import { loggedIn, type Browser } from "../helpers/http";
import { createTestUser, withPg, type TestUser } from "../helpers/supabase";

/** The exam runtime through the app's own API, as each role's browser would call it. */

let admin: Browser, teacher: Browser, proctor: Browser, outsider: Browser, student: Browser, classmate: Browser;
let proctorUser: TestUser, studentUser: TestUser;
let exam: Awaited<ReturnType<typeof openExam>>;
let attemptId: string, session: string;

const post = async (b: Browser, path: string, body: unknown = {}) => json(await b.request(path, { method: "POST", json: body }));
const get = async (b: Browser, path: string) => json(await b.request(path));
const paperOf = async (b: Browser, attempt: string, session: string) => json(await b.request(`/api/student/attempts/${attempt}`, { headers: { "x-exam-session": session } }));
const zero = "00000000-0000-0000-0000-000000000000";
const uuid = () => crypto.randomUUID();

beforeAll(async () => {
  const [a, t, p, o, s, c] = await Promise.all([
    createTestUser("academic_admin"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("teacher"),
    createTestUser("student"), createTestUser("student"),
  ]);
  proctorUser = p;
  studentUser = s;
  [admin, teacher, proctor, outsider, student, classmate] = await Promise.all([a, t, p, o, s, c].map((u) => loggedIn(u)));
  exam = await openExam(teacher, admin, await createSubject(), await createClassroom([s, c]));
});

describe("student takes the exam", () => {
  it("the schedule offers the open exam; starting returns a session and a server deadline", async () => {
    const list = await get(student, "/api/student/exams");
    expect(list.data.items.find((e: { id: string }) => e.id === exam.id)).toMatchObject({ exam_status: "approved", attempt_id: null, attempt_status: null });

    const started = await post(student, `/api/student/exams/${exam.id}/attempt`, { device: { fullscreen: true, userAgent: "test" } });
    expect(started.status).toBe(200);
    expect(started.data).toMatchObject({ ok: true, status: "in_progress", resumed: false });
    attemptId = started.data.attempt_id;
    session = started.data.session_id;
    expect(new Date(started.data.deadline_at).getTime()).toBeGreaterThan(new Date(started.data.server_now).getTime());
    expect((await get(student, "/api/student/exams")).data.items[0]).toMatchObject({ attempt_id: attemptId, attempt_status: "in_progress" });
  });

  it("the paper response has no key material and is not cacheable", async () => {
    const response = await student.request(`/api/student/attempts/${attemptId}`, { headers: { "x-exam-session": session } });
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(text).not.toMatch(/correct|is_correct|model_answer|rubric|แนวคำตอบลับ|เกณฑ์ลับ|score/);
    const paper = JSON.parse(text).data;
    expect(paper.items).toHaveLength(3);
    expect(paper.exam.title).toBe(exam.title);
    expect((await get(student, `/api/student/attempts/${attemptId}`)).status).toBe(400);
  });

  it("autosave, then lock on a reported event, unlock with the teacher's code, and submit", async () => {
    const paper = (await paperOf(student, attemptId, session)).data;
    const mcq = paper.items.find((i: { type: string }) => i.type === "mcq");
    const saved = await post(student, `/api/student/attempts/${attemptId}/sync`, { session_id: session, answers: [{ item_id: mcq.id, option_id: mcq.options[0].id, seq: 1 }] });
    expect(saved.data).toMatchObject({ ok: true, accepted: [{ item_id: mcq.id, seq: 1 }] });

    const locked = await post(student, `/api/student/attempts/${attemptId}/violations`, { session_id: session, type: "tab_hidden", client_event_id: uuid() });
    expect(locked.data).toMatchObject({ ok: true, status: "locked" });
    const refusedSave = await post(student, `/api/student/attempts/${attemptId}/sync`, { session_id: session, answers: [{ item_id: mcq.id, option_id: mcq.options[1].id, seq: 2 }] });
    expect(refusedSave.data).toMatchObject({ ok: false, reason: "ATTEMPT_LOCKED", accepted: [] });
    expect((await paperOf(student, attemptId, session)).data.items).toBeNull();

    // The control screen shows the locked student to the teacher.
    const monitor = await get(teacher, `/api/teacher/exams/${exam.id}/monitor`);
    expect(monitor.data.counts).toMatchObject({ assigned: 2, locked: 1, not_started: 1, in_progress: 0 });
    expect(monitor.data.students.find((s: { student_id: string }) => s.student_id === studentUser.id)).toMatchObject({ status: "locked", answered: 1, attempt_id: attemptId });

    // Only staff of this exam get a code.
    expect((await post(outsider, `/api/teacher/attempts/${attemptId}/unlock-code`)).status).toBe(404);
    expect((await post(proctor, `/api/teacher/attempts/${attemptId}/unlock-code`)).status).toBe(404);
    expect((await post(student, `/api/teacher/attempts/${attemptId}/unlock-code`)).status).toBe(403);
    const code = await post(teacher, `/api/teacher/attempts/${attemptId}/unlock-code`);
    expect(code.status).toBe(201);
    expect(code.data.code).toMatch(/^[0-9]{6}$/);

    // A classmate cannot use it; a malformed try is counted, not crashed.
    expect((await post(classmate, `/api/student/attempts/${attemptId}/unlock`, { session_id: session, code: code.data.code })).status).toBe(404);
    expect((await post(student, `/api/student/attempts/${attemptId}/unlock`, { session_id: session, code: "abc" })).data).toMatchObject({ ok: false, reason: "UNLOCK_CODE_INVALID" });
    const unlocked = await post(student, `/api/student/attempts/${attemptId}/unlock`, { session_id: session, code: code.data.code });
    expect(unlocked.data).toMatchObject({ ok: true, status: "in_progress", unlocks_used: 1 });
    session = unlocked.data.session_id;

    const history = await get(teacher, `/api/teacher/attempts/${attemptId}/events`);
    expect(history.data.events.map((e: { type: string }) => e.type)).toEqual(
      expect.arrayContaining(["started", "tab_hidden", "locked", "code_issued", "unlock_failed", "unlocked"]));
    expect(JSON.stringify(history.data)).not.toContain(code.data.code);
    expect((await get(outsider, `/api/teacher/attempts/${attemptId}/events`)).status).toBe(404);

    const key = uuid();
    const first = await post(student, `/api/student/attempts/${attemptId}/submit`, { session_id: session, idempotency_key: key });
    const second = await post(student, `/api/student/attempts/${attemptId}/submit`, { session_id: session, idempotency_key: key });
    expect(first.data).toMatchObject({ ok: true, status: "submitted", already_submitted: false });
    expect(second.data).toMatchObject({ ok: true, status: "submitted", already_submitted: true });
    expect(JSON.stringify(first.data)).not.toMatch(/score|points/);
  });
});

describe("exam control", () => {
  it("the owner assigns a proctor, who can then open the monitor and issue codes", async () => {
    expect((await get(proctor, `/api/teacher/exams/${exam.id}/monitor`)).status).toBe(404);
    const staff = await get(teacher, `/api/teacher/exams/${exam.id}/staff`);
    expect(staff.data.can_edit).toBe(true);
    expect(staff.data.teachers.map((t: { id: string }) => t.id)).toContain(proctorUser.id);
    expect(staff.data.staff).toEqual([expect.objectContaining({ duty: "owner" })]);

    expect((await json(await outsider.request(`/api/teacher/exams/${exam.id}/staff`, { method: "PUT", json: { staff: [] } }))).status).toBe(404);
    const bad = await json(await teacher.request(`/api/teacher/exams/${exam.id}/staff`, { method: "PUT", json: { staff: [{ teacher_id: studentUser.id, duty: "proctor" }] } }));
    expect([bad.status, bad.error.details.reason]).toEqual([400, "EXAM_STAFF_INVALID"]);
    const set = await json(await teacher.request(`/api/teacher/exams/${exam.id}/staff`, { method: "PUT", json: { staff: [{ teacher_id: proctorUser.id, duty: "proctor" }, { teacher_id: proctorUser.id, duty: "grader" }] } }));
    expect(set.data.count).toBe(2);

    const monitor = await get(proctor, `/api/teacher/exams/${exam.id}/monitor`);
    expect(monitor.status).toBe(200);
    expect(monitor.data.exam).toMatchObject({ can_issue_codes: true, can_close: false, is_admin: false });
    expect(monitor.data.counts).toMatchObject({ assigned: 2, submitted: 1, not_started: 1 });
    expect((await get(proctor, "/api/teacher/exams")).data.items.map((e: { id: string }) => e.id)).toContain(exam.id);
  });

  it("the paper cannot be withdrawn or edited after a student has started", async () => {
    for (const who of [teacher, admin]) {
      const r = await post(who, `/api/teacher/exams/${exam.id}/reopen`);
      expect([r.status, r.error.details.reason]).toEqual([409, "EXAM_HAS_ATTEMPTS"]);
    }
    const edit = await json(await teacher.request(`/api/teacher/exams/${exam.id}/questions`, { method: "PUT", json: { items: [] } }));
    expect(edit.status).toBe(409);
  });

  it("admin-only actions need a reason and are refused for teachers", async () => {
    const started = await post(classmate, `/api/student/exams/${exam.id}/attempt`);
    const other = started.data.attempt_id as string;
    for (const path of [`/api/admin/attempts/${other}/reinstate`, `/api/admin/attempts/${other}/finalize`, `/api/admin/exams/${exam.id}/cancel`]) {
      expect((await post(teacher, path, { reason: "ทดสอบสิทธิ์" })).status).toBe(403);
      expect((await post(admin, path, {})).status).toBe(400);
    }
    expect((await post(teacher, `/api/admin/attempts/${other}/extend`, { minutes: 5, reason: "ทดสอบสิทธิ์" })).status).toBe(403);
    expect((await post(admin, `/api/admin/attempts/${other}/extend`, { minutes: 5 })).status).toBe(400);
    expect((await post(admin, `/api/admin/attempts/${other}/extend`, { minutes: 500, reason: "นานเกิน" })).status).toBe(400);

    const before = new Date(started.data.deadline_at).getTime();
    const extended = await post(admin, `/api/admin/attempts/${other}/extend`, { minutes: 5, reason: "คอมพิวเตอร์ดับ" });
    expect(new Date(extended.data.deadline_at).getTime() - before).toBe(300_000);

    const notSuspended = await post(admin, `/api/admin/attempts/${other}/reinstate`, { reason: "ลองคืนสถานะ" });
    expect([notSuspended.status, notSuspended.error.details.reason]).toEqual([409, "ATTEMPT_NOT_SUSPENDED"]);
  });

  it("closing submits open attempts; emergency cancel is admin only", async () => {
    expect((await post(proctor, `/api/teacher/exams/${exam.id}/close`)).status).toBe(404);
    const closed = await post(teacher, `/api/teacher/exams/${exam.id}/close`);
    expect(closed.data).toEqual({ status: "closed", attempts_submitted: 1 });
    expect((await post(teacher, `/api/teacher/exams/${exam.id}/close`)).status).toBe(409);

    const cancelled = await post(admin, `/api/admin/exams/${exam.id}/cancel`, { reason: "ข้อสอบรั่ว ต้องจัดสอบใหม่" });
    expect(cancelled.data).toEqual({ status: "cancelled", attempts_cancelled: 0 });
    const kept = await withPg(async (db) => (await db.query("select count(*)::int as n from public.attempt_answers aa join public.attempts a on a.id = aa.attempt_id where a.exam_id = $1", [exam.id])).rows[0].n);
    expect(kept).toBe(1);
  });
});

describe("roles on the runtime routes", () => {
  const studentRoutes: [string, string, unknown?][] = [
    ["POST", `/api/student/exams/${zero}/attempt`, {}],
    ["GET", `/api/student/attempts/${zero}`],
    ["POST", `/api/student/attempts/${zero}/sync`, { session_id: zero, answers: [] }],
    ["POST", `/api/student/attempts/${zero}/violations`, { session_id: zero, type: "tab_hidden", client_event_id: zero }],
    ["POST", `/api/student/attempts/${zero}/unlock`, { session_id: zero, code: "123456" }],
    ["POST", `/api/student/attempts/${zero}/submit`, { session_id: zero, idempotency_key: zero }],
  ];
  it.each(studentRoutes)("%s %s: anonymous 401, teacher and admin 403", async (method, path, body) => {
    const { Browser: Anonymous } = await import("../helpers/http");
    expect((await new Anonymous().request(path, { method, json: body })).status).toBe(401);
    for (const who of [teacher, admin]) expect((await who.request(path, { method, json: body })).status).toBe(403);
  });

  const staffRoutes: [string, string, unknown?][] = [
    ["GET", `/api/teacher/exams/${zero}/monitor`],
    ["GET", `/api/teacher/exams/${zero}/staff`],
    ["PUT", `/api/teacher/exams/${zero}/staff`, { staff: [] }],
    ["POST", `/api/teacher/exams/${zero}/close`],
    ["GET", `/api/teacher/attempts/${zero}/events`],
    ["POST", `/api/teacher/attempts/${zero}/unlock-code`],
    ["POST", `/api/admin/attempts/${zero}/reinstate`, { reason: "เหตุผล" }],
    ["POST", `/api/admin/attempts/${zero}/extend`, { minutes: 5, reason: "เหตุผล" }],
    ["POST", `/api/admin/attempts/${zero}/finalize`, { reason: "เหตุผล" }],
    ["POST", `/api/admin/exams/${zero}/cancel`, { reason: "เหตุผล" }],
  ];
  it.each(staffRoutes)("%s %s: anonymous 401, student 403", async (method, path, body) => {
    const { Browser: Anonymous } = await import("../helpers/http");
    expect((await new Anonymous().request(path, { method, json: body })).status).toBe(401);
    expect((await classmate.request(path, { method, json: body })).status).toBe(403);
  });

  it("a write from another origin is refused", async () => {
    const r = await student.request(`/api/student/attempts/${attemptId}/sync`, { json: { session_id: session, answers: [] }, origin: "https://evil.example" });
    expect(r.status).toBe(403);
  });
});
