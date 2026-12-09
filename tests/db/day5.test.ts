import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { createClassroom, createSubject, openExam } from "../helpers/fixtures";
import { loggedIn, type Browser } from "../helpers/http";
import { anonClient, createTestUser, service, signIn, unique, withPg, type TestUser } from "../helpers/supabase";

/**
 * Day 5, straight against the Data API with each role's real token:
 * seat numbers, score reports, the audit log reader, and the fixes from the
 * security review (page session on submit and unlock, account rules).
 * The fixture exam has two multiple-choice questions (1 and 2 points) and one
 * essay (5 points).
 */

let adminB: Browser, teacherB: Browser;
let admin: SupabaseClient, owner: SupabaseClient, grader: SupabaseClient, proctor: SupabaseClient, outsider: SupabaseClient;
let adminUser: TestUser, graderUser: TestUser, proctorUser: TestUser;
let subjectId: string;

const uuid = () => crypto.randomUUID();
const sql = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withPg(async (db) => (await db.query(text, params)).rows as T[]);
const rpc = async (client: SupabaseClient, fn: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw Object.assign(new Error(`${fn}: ${error.message}`), { code: error.code });
  return data;
};
const refused = async (client: SupabaseClient, fn: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await client.rpc(fn, args);
  expect(data, fn).toBeNull();
  return error!;
};

type Item = { id: string; type: string; correct_option_id: string | null; options: { id: string }[] };

async function exam(count: number) {
  const users = await Promise.all(Array.from({ length: count }, () => createTestUser("student")));
  const classroomId = await createClassroom(users);
  const e = await openExam(teacherB, adminB, subjectId, classroomId);
  await rpc(owner, "set_exam_staff", { p_exam_id: e.id, p_staff: [{ teacher_id: graderUser.id, duty: "grader" }, { teacher_id: proctorUser.id, duty: "proctor" }] });
  const items = await sql<Item>(
    `select i.id, i.type, k.correct_option_id, i.content -> 'options' as options
       from public.exam_items i join public.exam_item_keys k on k.exam_item_id = i.id
      where i.exam_version_id = $1 order by i.position`, [e.versionId]);
  return { ...e, users, classroomId, mcq: items.filter((i) => i.type === "mcq"), essay: items.find((i) => i.type === "essay")! };
}
type Exam = Awaited<ReturnType<typeof exam>>;

async function start(e: Exam, user: TestUser) {
  const client = await signIn(user);
  const started = await rpc(client, "start_attempt", { p_exam_id: e.id });
  return { user, client, attemptId: started.attempt_id as string, session: started.session_id as string };
}
/** Answers `correct` multiple-choice questions correctly (and the essay if given), then submits. */
async function take(e: Exam, user: TestUser, correct: number, essay: string | null) {
  const t = await start(e, user);
  const answers: unknown[] = e.mcq.map((m, i) => ({
    item_id: m.id, seq: 1, option_id: i < correct ? m.correct_option_id : m.options.find((o) => o.id !== m.correct_option_id)!.id,
  }));
  if (essay !== null) answers.push({ item_id: e.essay.id, text: essay, seq: 1 });
  expect((await rpc(t.client, "sync_attempt", { p_attempt_id: t.attemptId, p_session_id: t.session, p_answers: answers })).ok).toBe(true);
  expect((await rpc(t.client, "submit_attempt", { p_attempt_id: t.attemptId, p_session_id: t.session, p_idempotency_key: uuid() })).status).toBe("submitted");
  return t;
}

beforeAll(async () => {
  const [a, t, g, p, o] = await Promise.all([
    createTestUser("academic_admin"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("teacher"),
  ]);
  adminUser = a; graderUser = g; proctorUser = p;
  [adminB, teacherB] = await Promise.all([loggedIn(a), loggedIn(t)]);
  [admin, owner, grader, proctor, outsider] = await Promise.all([a, t, g, p, o].map((u) => signIn(u)));
  subjectId = await createSubject(`วิชารายงาน ${unique()}`);
});

describe("seat numbers", () => {
  let students: TestUser[], classroomId: string;
  const seats = async () => Object.fromEntries((await sql<{ student_id: string; seat_no: number | null }>(
    "select student_id, seat_no from public.classroom_students where classroom_id = $1", [classroomId])).map((r) => [r.student_id, r.seat_no]));
  const set = (client: SupabaseClient, list: [TestUser, number | null][], room = classroomId) =>
    client.rpc("set_seat_numbers", { p_classroom_id: room, p_seats: list.map(([u, n]) => ({ student_id: u.id, seat_no: n })) });

  beforeAll(async () => {
    students = await Promise.all([1, 2, 3].map(() => createTestUser("student")));
    classroomId = await createClassroom(students);
  });

  it("the admin sets them; two students can swap in one call", async () => {
    const [a, b, c] = students;
    expect((await set(admin, [[a, 1], [b, 2], [c, 3]])).data).toEqual({ updated: 3 });
    expect((await set(admin, [[a, 2], [b, 1]])).error).toBeNull();
    expect(await seats()).toEqual({ [a.id]: 2, [b.id]: 1, [c.id]: 3 });
  });

  it("a number cannot be used twice in one classroom, by any path", async () => {
    const [a, b, c] = students;
    const before = await seats();
    // Twice in the same request.
    expect((await set(admin, [[a, 5], [b, 5]])).error).toMatchObject({ code: "55000", message: "SEAT_DUPLICATE" });
    // A number another student of the classroom already holds.
    expect((await set(admin, [[a, 3]])).error).toMatchObject({ code: "55000", message: "SEAT_DUPLICATE" });
    // Writing the table directly as the admin.
    const direct = await admin.from("classroom_students").update({ seat_no: 3 }).eq("classroom_id", classroomId).eq("student_id", a.id);
    expect(direct.error?.code).toBe("23505");
    // Even the database owner.
    await withPg(async (db) => {
      await expect(db.query("update public.classroom_students set seat_no = 3 where classroom_id = $1 and student_id = $2", [classroomId, a.id])).rejects.toThrow(/classroom_students_seat_unique/);
    });
    expect(await seats()).toEqual(before);
    // The same number in another classroom is fine, and a number can be cleared.
    const other = await createTestUser("student");
    const otherRoom = await createClassroom([other]);
    expect((await set(admin, [[other, 3]], otherRoom)).error).toBeNull();
    expect((await set(admin, [[c, null]])).error).toBeNull();
    expect((await set(admin, [[a, 3]])).error).toBeNull();
  });

  it("bad input changes nothing; only the admin may set seats", async () => {
    const [a, b] = students;
    const before = await seats();
    const stranger = await createTestUser("student");
    expect((await set(admin, [[a, 9], [stranger, 10]])).error).toMatchObject({ code: "22023", message: "SEAT_STUDENT_NOT_IN_CLASSROOM" });
    expect((await set(admin, [[a, 0]])).error).toMatchObject({ code: "22023", message: "SEAT_OUT_OF_RANGE" });
    expect((await set(admin, [[a, 1000]])).error).toMatchObject({ code: "22023", message: "SEAT_OUT_OF_RANGE" });
    expect((await set(admin, [[a, 7], [a, 8]])).error).toMatchObject({ code: "22023", message: "SEAT_INPUT_INVALID" });
    for (const client of [owner, await signIn(b), anonClient()]) {
      expect((await set(client, [[a, 9]])).error?.code).toBe("42501");
      expect((await client.from("classroom_students").update({ seat_no: 9 }).eq("classroom_id", classroomId).eq("student_id", a.id).select()).data ?? []).toEqual([]);
    }
    expect(await seats()).toEqual(before);
  });
});

describe("score reports", () => {
  let e: Exam;
  let a: Awaited<ReturnType<typeof take>>;
  let studentA: TestUser, studentB: TestUser, studentC: TestUser, studentD: TestUser;

  beforeAll(async () => {
    e = await exam(4);
    [studentA, studentB, studentC, studentD] = e.users;
    await rpc(admin, "set_seat_numbers", { p_classroom_id: e.classroomId, p_seats: [
      { student_id: studentA.id, seat_no: 2 }, { student_id: studentB.id, seat_no: 1 }, { student_id: studentC.id, seat_no: 3 },
    ] });
    a = await take(e, studentA, 2, "คำตอบอัตนัยของ A");   // 3 points + essay waiting
    await take(e, studentB, 1, null);                       // 1 point, essay left blank
    await start(e, studentD);                               // started, not submitted
    // studentC never enters.
  });

  it("lists every assigned student by seat number, with multiple-choice and essay points apart and provisional marked", async () => {
    const r = await rpc(owner, "exam_score_report", { p_exam_id: e.id });
    expect(r.exam).toMatchObject({ id: e.id, total_points: 8, auto_points: 3, essay_points: 5, exam_over: false });
    expect(r.students.map((s: { student_id: string }) => s.student_id)).toEqual([studentB.id, studentA.id, studentC.id, studentD.id]);
    const row = (u: TestUser) => r.students.find((s: { student_id: string }) => s.student_id === u.id);
    expect(row(studentA)).toMatchObject({ seat_no: 2, status: "submitted", auto_score: 3, essay_score: 0, score: 3, is_final: false, full_name: studentA.fullName, student_code: studentA.studentCode });
    expect(row(studentB)).toMatchObject({ seat_no: 1, status: "submitted", auto_score: 1, essay_score: 0, score: 1, is_final: true });
    expect(row(studentC)).toMatchObject({ seat_no: 3, status: "not_started", score: null, is_final: null, attempt_id: null });
    expect(row(studentD)).toMatchObject({ seat_no: null, status: "in_progress", score: null });
    expect(r.summary).toEqual({
      assigned: 4, attended: 3, absent: 1, submitted: 2, final_count: 1, provisional_count: 1,
      average: 2, highest: 3, lowest: 1, auto_average: 2, essay_average: 0,
    });
    expect(r.classrooms).toHaveLength(1);
    expect(r.classrooms[0]).toMatchObject({ classroom_id: e.classroomId, assigned: 4, absent: 1, average: 2 });
  });

  it("after grading the total is final and the statistics follow", async () => {
    await rpc(grader, "grade_essay", { p_attempt_id: a.attemptId, p_item_id: e.essay.id, p_points: 4.5 });
    const r = await rpc(grader, "exam_score_report", { p_exam_id: e.id });
    expect(r.students.find((s: { student_id: string }) => s.student_id === studentA.id)).toMatchObject({ auto_score: 3, essay_score: 4.5, score: 7.5, is_final: true });
    expect(r.summary).toMatchObject({ final_count: 2, provisional_count: 0, average: 4.25, highest: 7.5, lowest: 1, auto_average: 2, essay_average: 2.25 });
  });

  it("a report carries points only: no question, option, key, model answer or rubric", async () => {
    for (const [fn, args] of [
      ["exam_score_report", { p_exam_id: e.id }], ["subject_score_report", { p_subject_id: subjectId }],
      ["student_score_report", { p_student_id: studentA.id }], ["report_index", {}],
    ] as const) {
      const text = JSON.stringify(await rpc(admin, fn, args));
      expect(text, fn).not.toMatch(/correct|option|model_answer|rubric|stem|แนวคำตอบลับ|เกณฑ์ลับ|essay_text|คำตอบอัตนัยของ A/);
    }
  });

  it("subject report: one line per exam the caller may see; totals count students across exams", async () => {
    const r = await rpc(owner, "subject_score_report", { p_subject_id: subjectId });
    const line = r.exams.find((x: { id: string }) => x.id === e.id);
    expect(line).toMatchObject({ title: e.title, total_points: 8, assigned: 4, attended: 3, absent: 1, submitted: 2, average: 4.25, highest: 7.5, lowest: 1 });
    expect(r.totals.exams).toBe(r.exams.length);
    expect(r.totals).not.toHaveProperty("average");
    // A teacher with no part in these exams gets the subject and no exam.
    const none = await rpc(outsider, "subject_score_report", { p_subject_id: subjectId });
    expect(none.exams).toEqual([]);
    expect(none.totals).toMatchObject({ exams: 0, assigned: 0 });
  });

  it("student report: the student's exams with classroom and seat number", async () => {
    const r = await rpc(admin, "student_score_report", { p_student_id: studentA.id });
    expect(r.student).toMatchObject({ student_code: studentA.studentCode, full_name: studentA.fullName });
    expect(r.student.classrooms[0]).toMatchObject({ seat_no: 2 });
    expect(r.exams).toHaveLength(1);
    expect(r.exams[0]).toMatchObject({ id: e.id, attempt_status: "submitted", auto_score: 3, essay_score: 4.5, score: 7.5, is_final: true, seat_no: 2 });
    const absent = await rpc(owner, "student_score_report", { p_student_id: studentC.id });
    expect(absent.exams[0]).toMatchObject({ attempt_status: "not_started", score: null });
  });

  it("only the owner, a grader and the admin see scores", async () => {
    const studentClient = await signIn(studentA);
    expect((await refused(proctor, "exam_score_report", { p_exam_id: e.id })).code).toBe("42501");
    expect((await refused(outsider, "exam_score_report", { p_exam_id: e.id })).code).toBe("P0002");
    expect((await refused(outsider, "student_score_report", { p_student_id: studentA.id })).code).toBe("P0002");
    for (const fn of ["exam_score_report", "subject_score_report", "student_score_report"] as const) {
      const args = fn === "exam_score_report" ? { p_exam_id: e.id } : fn === "subject_score_report" ? { p_subject_id: subjectId } : { p_student_id: studentA.id };
      expect(["42501", "P0002"], fn).toContain((await refused(studentClient, fn, args)).code);
      expect((await anonClient().rpc(fn, args)).error, fn).not.toBeNull();
    }
    expect((await studentClient.rpc("report_index")).data).toBeNull();
    // The index lists the exam for those who may open its report, and not for the others.
    const has = async (c: SupabaseClient) => (await rpc(c, "report_index")).exams.some((x: { id: string }) => x.id === e.id);
    expect(await has(owner)).toBe(true);
    expect(await has(grader)).toBe(true);
    expect(await has(admin)).toBe(true);
    expect(await has(proctor)).toBe(false);
    expect(await has(outsider)).toBe(false);
  });

  it("a download is written to the audit log; viewing is not", async () => {
    const count = async () => (await sql<{ n: number }>("select count(*)::int n from public.audit_logs where action = 'report.export' and entity_id = $1", [e.id]))[0].n;
    const before = await count();
    await rpc(owner, "exam_score_report", { p_exam_id: e.id });
    expect(await count()).toBe(before);
    await rpc(owner, "exam_score_report", { p_exam_id: e.id, p_export: "xlsx" });
    expect(await count()).toBe(before + 1);
    const row = (await sql<{ detail: unknown; actor_role: string }>("select detail, actor_role from public.audit_logs where action = 'report.export' and entity_id = $1 order by id desc limit 1", [e.id]))[0];
    expect(row).toEqual({ detail: { report: "exam", format: "xlsx" }, actor_role: "teacher" });
  });
});

describe("audit log reader", () => {
  const search = (client: SupabaseClient, args: Record<string, unknown> = {}) => client.rpc("audit_log_search", args);

  it("finds events by user, by kind and by time; newest first; pages", async () => {
    const target = await createTestUser("student");
    const from = new Date(Date.now() - 1000).toISOString();
    await rpc(admin, "admin_password_was_reset", { p_user_id: target.id });
    const roomId = await createClassroom([]);
    expect((await admin.from("classroom_students").insert({ classroom_id: roomId, student_id: target.id })).error).toBeNull();

    // By the person the event is about (their code), and by the person who did it (their name).
    const byTarget = (await search(admin, { p_user: target.studentCode })).data;
    expect(byTarget.items.map((i: { action: string }) => i.action)).toContain("auth.password_reset");
    const reset = byTarget.items.find((i: { action: string }) => i.action === "auth.password_reset");
    expect(reset).toMatchObject({ actor_id: adminUser.id, actor_name: adminUser.fullName, actor_role: "academic_admin", entity_id: target.id, target_name: target.fullName });
    const byActor = (await search(admin, { p_user: adminUser.fullName, p_from: from })).data;
    expect(byActor.items.length).toBeGreaterThanOrEqual(2);
    expect(byActor.items.every((i: { actor_id: string }) => i.actor_id === adminUser.id)).toBe(true);
    const ids = byActor.items.map((i: { id: number }) => i.id);
    expect(ids).toEqual([...ids].sort((x, y) => y - x));

    // By kind: a category or one exact action.
    const category = (await search(admin, { p_action: "auth", p_user: target.studentCode })).data;
    expect(category.items.length).toBeGreaterThan(0);
    expect(category.items.every((i: { action: string }) => i.action.startsWith("auth."))).toBe(true);
    const exact = (await search(admin, { p_action: "classroom_students.insert", p_from: from, p_user: adminUser.fullName })).data;
    expect(exact.items.every((i: { action: string }) => i.action === "classroom_students.insert")).toBe(true);
    expect(exact.items.length).toBeGreaterThan(0);

    // By time.
    expect((await search(admin, { p_user: target.studentCode, p_to: from })).data.items).toEqual([]);
    expect((await search(admin, { p_user: target.studentCode, p_from: new Date(Date.now() + 60_000).toISOString() })).data.items).toEqual([]);

    // Paging.
    const first = (await search(admin, { p_limit: 2 })).data;
    expect(first.items).toHaveLength(2);
    expect(first.next_before_id).toBe(first.items[1].id);
    const second = (await search(admin, { p_limit: 2, p_before_id: first.next_before_id })).data;
    expect(second.items[0].id).toBeLessThan(first.items[1].id);
    // A search term is text, not a pattern.
    expect((await search(admin, { p_user: "%" })).data.items).toEqual([]);
    expect((await search(admin, { p_action: "auth'; drop table x" })).error).toMatchObject({ code: "22023" });
  });

  it("only the Academic Admin can read it", async () => {
    const student = await signIn(await createTestUser("student"));
    for (const client of [owner, student, anonClient()]) {
      expect((await search(client)).error).not.toBeNull();
      expect((await client.from("audit_logs").select("id").limit(1)).data ?? []).toEqual([]);
    }
  });

  it("nobody can change or remove a row, the admin included", async () => {
    const id = (await search(admin, { p_limit: 1 })).data.items[0].id;
    for (const client of [admin, owner, service]) {
      const updated = await client.from("audit_logs").update({ action: "tampered" }).eq("id", id).select();
      expect(updated.data ?? []).toEqual([]);
      const deleted = await client.from("audit_logs").delete().eq("id", id).select();
      expect(deleted.data ?? []).toEqual([]);
      const inserted = await client.from("audit_logs").insert({ action: "fake.event", entity_type: "x" }).select();
      if (client !== service) expect(inserted.error).not.toBeNull();
    }
    expect((await sql("select action from public.audit_logs where id = $1", [id]))[0]).toBeDefined();
    expect((await sql<{ n: number }>("select count(*)::int n from public.audit_logs where action = 'tampered'"))[0].n).toBe(0);
  });
});

describe("page session on submit and unlock (review finding 7)", () => {
  it("a browser that was replaced can neither submit nor redeem a code", async () => {
    const e = await exam(1);
    const t = await start(e, e.users[0]);
    await rpc(t.client, "sync_attempt", { p_attempt_id: t.attemptId, p_session_id: t.session, p_answers: [{ item_id: e.mcq[0].id, option_id: e.mcq[0].correct_option_id, seq: 1 }] });
    const stale = uuid();

    expect(await rpc(t.client, "submit_attempt", { p_attempt_id: t.attemptId, p_session_id: stale, p_idempotency_key: uuid() }))
      .toMatchObject({ ok: false, reason: "SESSION_REPLACED", status: "in_progress" });
    expect((await t.client.rpc("submit_attempt", { p_attempt_id: t.attemptId, p_session_id: null, p_idempotency_key: uuid() })).data)
      .toMatchObject({ ok: false, reason: "SESSION_REPLACED" });

    await rpc(t.client, "report_violation", { p_attempt_id: t.attemptId, p_session_id: t.session, p_type: "tab_hidden", p_client_event_id: uuid() });
    const { code } = await rpc(owner, "issue_unlock_code", { p_attempt_id: t.attemptId });
    expect(await rpc(t.client, "redeem_unlock_code", { p_attempt_id: t.attemptId, p_session_id: stale, p_code: code }))
      .toMatchObject({ ok: false, reason: "SESSION_REPLACED", status: "locked" });
    // The code was not used up and no try was counted.
    expect((await sql("select used_at, failed_tries from public.unlock_codes where attempt_id = $1", [t.attemptId]))[0]).toEqual({ used_at: null, failed_tries: 0 });
    const unlocked = await rpc(t.client, "redeem_unlock_code", { p_attempt_id: t.attemptId, p_session_id: t.session, p_code: code });
    expect(unlocked).toMatchObject({ ok: true, status: "in_progress" });

    // The page session changed with the unlock: the old one no longer submits, the new one does.
    expect((await rpc(t.client, "submit_attempt", { p_attempt_id: t.attemptId, p_session_id: t.session, p_idempotency_key: uuid() })).reason).toBe("SESSION_REPLACED");
    expect(await rpc(t.client, "submit_attempt", { p_attempt_id: t.attemptId, p_session_id: unlocked.session_id, p_idempotency_key: uuid() }))
      .toMatchObject({ ok: true, status: "submitted", already_submitted: false });
    // Once submitted, asking again from anywhere only reports the outcome.
    expect(await rpc(t.client, "submit_attempt", { p_attempt_id: t.attemptId, p_session_id: stale, p_idempotency_key: uuid() }))
      .toMatchObject({ ok: true, status: "submitted", already_submitted: true });
    expect((await sql("select auto_score::float from public.attempts where id = $1", [t.attemptId]))[0]).toEqual({ auto_score: 1 });
  });
});

describe("account rules in the database (review findings 6 and 9)", () => {
  it("an account that still has its temporary password can do nothing through the Data API", async () => {
    const e = await exam(1);
    await sql("update public.profiles set must_change_password = true where id = $1", [e.users[0].id]);
    const student = await signIn(e.users[0]);
    expect((await student.rpc("start_attempt", { p_exam_id: e.id })).error).not.toBeNull();
    expect((await student.rpc("student_exam_list")).data ?? []).toEqual([]);
    expect((await student.from("classroom_students").select("classroom_id")).data ?? []).toEqual([]);
    expect((await sql("select 1 from public.attempts where exam_id = $1", [e.id]))).toEqual([]);

    const teacher = await createTestUser("teacher", { mustChangePassword: true });
    const t = await signIn(teacher);
    expect((await t.from("questions").select("id").limit(1)).data ?? []).toEqual([]);
    expect((await t.rpc("report_index")).data).toBeNull();
    expect((await t.rpc("staff_directory")).data ?? []).toEqual([]);

    // Once the flag is cleared (the app does this after a real password change) access returns.
    await sql("update public.profiles set must_change_password = false where id = $1", [e.users[0].id]);
    expect((await student.rpc("start_attempt", { p_exam_id: e.id })).error).toBeNull();
  });

  it("changing the Auth e-mail directly ends the account's access", async () => {
    const user = await createTestUser("student");
    const client = await signIn(user);
    expect((await client.rpc("current_profile")).data).toHaveLength(1);
    const moved = `${unique("moved")}@test.invalid`;
    expect((await service.auth.admin.updateUserById(user.id, { email: moved, email_confirm: true })).error).toBeNull();
    // No new token under the new address, and no refresh of the old session.
    expect((await anonClient().auth.signInWithPassword({ email: moved, password: user.password })).data.session).toBeNull();
    expect((await client.auth.refreshSession()).data.session).toBeNull();
  });

  it("an admin password reset ends the account's open sign-ins", async () => {
    const user = await createTestUser("student");
    const client = await signIn(user);
    const sessions = async () => (await sql<{ n: number }>("select count(*)::int n from auth.sessions where user_id = $1", [user.id]))[0].n;
    expect(await sessions()).toBe(1);
    await rpc(admin, "admin_password_was_reset", { p_user_id: user.id });
    expect(await sessions()).toBe(0);
    expect((await client.auth.refreshSession()).data.session).toBeNull();
    // And until the password is changed, the still-valid access token gets nothing.
    expect((await client.rpc("student_exam_list")).data ?? []).toEqual([]);
  });
});
