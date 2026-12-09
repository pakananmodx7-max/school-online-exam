import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { createClassroom, createSubject, openExam } from "../helpers/fixtures";
import { loggedIn, type Browser } from "../helpers/http";
import { anonClient, createTestUser, signIn, withPg, type TestUser } from "../helpers/supabase";

/**
 * Day 4, straight against the Data API with each role's real token:
 * the re-entry policy, essay grading, result publication and device checks.
 * The fixture exam has two multiple-choice questions (1 and 2 points) and one
 * essay (5 points).
 */

let adminB: Browser, teacherB: Browser;
let admin: SupabaseClient, owner: SupabaseClient, grader: SupabaseClient, proctor: SupabaseClient, outsider: SupabaseClient;
let graderUser: TestUser, proctorUser: TestUser;
let subjectId: string;

const uuid = () => crypto.randomUUID();
const sql = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withPg(async (db) => (await db.query(text, params)).rows as T[]);
const rpc = async (client: SupabaseClient, fn: string, args: Record<string, unknown>) => {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw Object.assign(new Error(`${fn}: ${error.message}`), { code: error.code });
  return data;
};
const refused = async (client: SupabaseClient, fn: string, args: Record<string, unknown>) => {
  const { data, error } = await client.rpc(fn, args);
  expect(data, fn).toBeNull();
  return error!;
};

const current = async (t: { attemptId: string }) => (await sql<{ session_id: string }>("select session_id from public.attempts where id = $1", [t.attemptId]))[0].session_id;
type Taker = { user: TestUser; client: SupabaseClient; attemptId: string; session: string };
type Item = { id: string; type: string; points: string; correct_option_id: string | null; options: { id: string }[] };

/** An open exam with a grader and a proctor assigned, and `count` students in one classroom. */
async function exam(count = 1) {
  const users = await Promise.all(Array.from({ length: count }, () => createTestUser("student")));
  const classroomId = await createClassroom(users);
  const e = await openExam(teacherB, adminB, subjectId, classroomId);
  await rpc(owner, "set_exam_staff", { p_exam_id: e.id, p_staff: [{ teacher_id: graderUser.id, duty: "grader" }, { teacher_id: proctorUser.id, duty: "proctor" }] });
  const items = await sql<Item>(
    `select i.id, i.type, i.points, k.correct_option_id, i.content -> 'options' as options
       from public.exam_items i join public.exam_item_keys k on k.exam_item_id = i.id
      where i.exam_version_id = $1 order by i.position`, [e.versionId]);
  return { ...e, users, classroomId, items, mcq: items.filter((i) => i.type === "mcq"), essay: items.find((i) => i.type === "essay")! };
}
type Exam = Awaited<ReturnType<typeof exam>>;

async function start(e: Exam, user: TestUser): Promise<Taker> {
  const client = await signIn(user);
  const started = await rpc(client, "start_attempt", { p_exam_id: e.id });
  return { user, client, attemptId: started.attempt_id, session: started.session_id };
}
/** Answers (both multiple-choice correctly unless told otherwise, and the essay if given), then submits. */
async function take(e: Exam, user: TestUser, options: { essay?: string | null; correct?: number } = {}) {
  const t = await start(e, user);
  const correct = options.correct ?? 2;
  const answers: unknown[] = e.mcq.map((m, i) => ({
    item_id: m.id, seq: 1,
    option_id: i < correct ? m.correct_option_id : m.options.find((o) => o.id !== m.correct_option_id)!.id,
  }));
  if (options.essay !== null) answers.push({ item_id: e.essay.id, text: options.essay ?? "คำตอบอัตนัยของนักเรียน", seq: 1 });
  expect((await rpc(t.client, "sync_attempt", { p_attempt_id: t.attemptId, p_session_id: t.session, p_answers: answers })).ok).toBe(true);
  expect((await rpc(t.client, "submit_attempt", { p_attempt_id: t.attemptId, p_session_id: t.session, p_idempotency_key: uuid() })).status).toBe("submitted");
  return t;
}
const grade = (client: SupabaseClient, t: Taker, e: Exam, points: number | null, extra: Record<string, unknown> = {}) =>
  rpc(client, "grade_essay", { p_attempt_id: t.attemptId, p_item_id: e.essay.id, p_points: points, ...extra });
const result = (t: Taker, e: Exam) => rpc(t.client, "get_my_result", { p_exam_id: e.id });
const attempt = async (t: Taker) =>
  (await sql<{ status: string; unlock_count: number; violation_count: number; reentry_free: boolean }>(
    "select status, unlock_count, violation_count, reentry_free from public.attempts where id = $1", [t.attemptId]))[0];
const events = async (t: Taker) => (await sql<{ type: string }>("select type from public.attempt_events where attempt_id = $1 order by id", [t.attemptId])).map((x) => x.type);
const past = (t: Taker) => sql("update public.attempts set started_at = started_at - interval '1 minute' where id = $1", [t.attemptId]);

beforeAll(async () => {
  const [a, t, g, p, o] = await Promise.all([
    createTestUser("academic_admin"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("teacher"),
  ]);
  graderUser = g;
  proctorUser = p;
  subjectId = await createSubject();
  [adminB, teacherB] = await Promise.all([loggedIn(a), loggedIn(t)]);
  [admin, owner, grader, proctor, outsider] = await Promise.all([signIn(a), signIn(t), signIn(g), signIn(p), signIn(o)]);
});

describe("refresh and re-entry policy, enforced by the server", () => {
  it("a second start_attempt on a running attempt is one violation and locks it, whatever the browser reports", async () => {
    const e = await exam();
    const t = await start(e, e.users[0]);
    await rpc(t.client, "sync_attempt", { p_attempt_id: t.attemptId, p_session_id: t.session, p_answers: [{ item_id: e.essay.id, text: "ก่อนรีเฟรช", seq: 1 }] });
    await past(t);

    // No violation report is sent at all: a modified page cannot hide a refresh.
    const again = await rpc(t.client, "start_attempt", { p_exam_id: e.id });
    expect(again).toMatchObject({ status: "locked", resumed: true, unlocks_used: 0 });
    expect(await attempt(t)).toMatchObject({ status: "locked", violation_count: 1 });
    expect(await events(t)).toContain("page_reentry");

    // Locked means locked: no paper, no saving, and the answer from before is intact.
    const paper = await rpc(t.client, "get_attempt_paper", { p_attempt_id: t.attemptId, p_session_id: again.session_id });
    expect(paper.items).toBeNull();
    const save = await rpc(t.client, "sync_attempt", { p_attempt_id: t.attemptId, p_session_id: again.session_id, p_answers: [{ item_id: e.essay.id, text: "หลังรีเฟรช", seq: 2 }] });
    expect(save).toMatchObject({ ok: false, reason: "ATTEMPT_LOCKED" });
    expect((await sql<{ essay_text: string }>("select essay_text from public.attempt_answers where attempt_id = $1", [t.attemptId]))[0].essay_text).toBe("ก่อนรีเฟรช");

    // Entering again while locked is not another violation.
    await rpc(t.client, "start_attempt", { p_exam_id: e.id });
    expect(await attempt(t)).toMatchObject({ status: "locked", violation_count: 1 });
  });

  it("a doubled start request in the first seconds is not a violation", async () => {
    const e = await exam();
    const t = await start(e, e.users[0]);
    expect((await rpc(t.client, "start_attempt", { p_exam_id: e.id })).status).toBe("in_progress");
    expect(await attempt(t)).toMatchObject({ status: "in_progress", violation_count: 0 });
  });

  it("a lost connection alone is not a violation", async () => {
    const e = await exam();
    const t = await start(e, e.users[0]);
    await past(t);
    // Two minutes of silence, then the page (never reloaded) syncs again with its session.
    await sql("update public.attempts set last_seen_at = now() - interval '2 minutes' where id = $1", [t.attemptId]);
    const back = await rpc(t.client, "sync_attempt", { p_attempt_id: t.attemptId, p_session_id: t.session, p_answers: [{ item_id: e.essay.id, text: "ตอบระหว่างเน็ตหลุด", seq: 1 }] });
    expect(back).toMatchObject({ ok: true, status: "in_progress" });
    expect(await attempt(t)).toMatchObject({ status: "in_progress", unlock_count: 0 });
    expect(await events(t)).toContain("heartbeat_gap"); // recorded for the teacher to see, not a lock
  });

  it("re-entry with no unlock left suspends; after reinstatement the student gets in once, and unlocks are not given back", async () => {
    const e = await exam();
    await rpc(admin, "set_exam_policy", { p_exam_id: e.id, p_policy: { max_unlocks: 1, unlock_code_ttl_seconds: 300, unlock_issuers: "exam_staff", require_fullscreen: true, heartbeat_gap_action: "flag", heartbeat_gap_seconds: 60 } });
    const t = await start(e, e.users[0]);
    await past(t);
    expect((await rpc(t.client, "start_attempt", { p_exam_id: e.id })).status).toBe("locked");
    const { code } = await rpc(proctor, "issue_unlock_code", { p_attempt_id: t.attemptId });
    expect((await rpc(t.client, "redeem_unlock_code", { p_attempt_id: t.attemptId, p_session_id: await current(t), p_code: code })).status).toBe("in_progress");

    expect((await rpc(t.client, "start_attempt", { p_exam_id: e.id })).status).toBe("suspended");
    // A suspended student looking at the page again changes nothing.
    expect((await rpc(t.client, "start_attempt", { p_exam_id: e.id })).status).toBe("suspended");

    expect((await refused(proctor, "reinstate_attempt", { p_attempt_id: t.attemptId, p_reason: "ขอคืนสถานะ" })).code).toBe("42501");
    expect((await refused(admin, "reinstate_attempt", { p_attempt_id: t.attemptId, p_reason: " " })).message).toBe("REASON_REQUIRED");
    await rpc(admin, "reinstate_attempt", { p_attempt_id: t.attemptId, p_reason: "เครื่องดับเอง ตรวจสอบแล้ว" });
    expect(await attempt(t)).toMatchObject({ status: "in_progress", unlock_count: 1, reentry_free: true });

    // The way back in is free exactly once.
    expect((await rpc(t.client, "start_attempt", { p_exam_id: e.id })).status).toBe("in_progress");
    expect(await attempt(t)).toMatchObject({ status: "in_progress", unlock_count: 1, reentry_free: false });
    expect((await rpc(t.client, "start_attempt", { p_exam_id: e.id })).status).toBe("suspended");
  });

  it("flooding the event history never switches the lock off (review finding 1)", async () => {
    const e = await exam();
    const t = await start(e, e.users[0]);
    // A second device hammers sync with a wrong session id: free, and it used to fill a global cap.
    for (let i = 0; i < 30; i++) await rpc(t.client, "sync_attempt", { p_attempt_id: t.attemptId, p_session_id: uuid(), p_answers: [] });
    expect((await events(t)).filter((x) => x === "session_takeover")).toHaveLength(1); // at most one a minute
    // Even with far more rows than any cap, a real violation still locks and is still recorded.
    await sql(`insert into public.attempt_events (attempt_id, type) select $1, t from generate_series(1, 400), unnest(array['session_takeover','unlock_failed','tab_hidden','resumed']) t`, [t.attemptId]);
    const report = await rpc(t.client, "report_violation", { p_attempt_id: t.attemptId, p_session_id: t.session, p_type: "tab_hidden", p_client_event_id: uuid() });
    expect(report).toMatchObject({ ok: true, status: "locked" });
    expect(await attempt(t)).toMatchObject({ status: "locked", violation_count: 1 });
    expect((await events(t)).at(-1)).toBe("locked");
    expect((await events(t)).at(-2)).toBe("tab_hidden");

    // Noise that changes nothing stops being stored; the table cannot be filled.
    const before = (await events(t)).length;
    for (let i = 0; i < 5; i++) await rpc(t.client, "redeem_unlock_code", { p_attempt_id: t.attemptId, p_session_id: await current(t), p_code: "000000" });
    for (let i = 0; i < 5; i++) await rpc(t.client, "report_violation", { p_attempt_id: t.attemptId, p_session_id: t.session, p_type: "tab_hidden", p_client_event_id: uuid() });
    expect((await events(t)).length).toBe(before);
    // What staff do is always recorded, and the unlock still works.
    const { code } = await rpc(owner, "issue_unlock_code", { p_attempt_id: t.attemptId });
    const unlocked = await rpc(t.client, "redeem_unlock_code", { p_attempt_id: t.attemptId, p_session_id: await current(t), p_code: code });
    expect(unlocked.status).toBe("in_progress");
    expect((await events(t)).slice(-2)).toEqual(["code_issued", "unlocked"]);
    // And the next violation locks again.
    expect((await rpc(t.client, "report_violation", { p_attempt_id: t.attemptId, p_session_id: unlocked.session_id, p_type: "window_blur", p_client_event_id: uuid() })).status).toBe("locked");
  });

  it("a violation report cannot be used to hide a long silence (review finding 4)", async () => {
    const e = await exam();
    await rpc(admin, "set_exam_policy", { p_exam_id: e.id, p_policy: { max_unlocks: 3, unlock_code_ttl_seconds: 300, unlock_issuers: "exam_staff", require_fullscreen: false, heartbeat_gap_action: "lock", heartbeat_gap_seconds: 30 } });
    const t = await start(e, e.users[0]);
    await sql("update public.attempts set last_seen_at = now() - interval '10 minutes' where id = $1", [t.attemptId]);
    // fullscreen_exit does not lock under this policy, and used to reset the silence clock.
    const r = await rpc(t.client, "report_violation", { p_attempt_id: t.attemptId, p_session_id: t.session, p_type: "fullscreen_exit", p_client_event_id: uuid() });
    expect(r.status).toBe("locked");
    expect(await events(t)).toContain("heartbeat_gap");
  });

  it("nobody can start once the exam is closed or cancelled (review finding 3)", async () => {
    const e = await exam(2);
    await start(e, e.users[0]);
    await rpc(owner, "close_exam", { p_exam_id: e.id });
    expect((await refused(await signIn(e.users[1]), "start_attempt", { p_exam_id: e.id })).message).toBe("EXAM_NOT_OPEN");
    expect(await sql("select 1 from public.attempts where exam_id = $1 and status in ('in_progress', 'locked')", [e.id])).toHaveLength(0);
  });
});

describe("essay grading", () => {
  let e: Exam, a: Taker, b: Taker, blank: Taker, running: Taker;
  beforeAll(async () => {
    e = await exam(5);
    await sql("update public.classroom_students set seat_no = $3 where classroom_id = $1 and student_id = $2", [e.classroomId, e.users[0].id, 12]);
    await sql("update public.classroom_students set seat_no = $3 where classroom_id = $1 and student_id = $2", [e.classroomId, e.users[1].id, 3]);
    a = await take(e, e.users[0], { essay: "คำตอบของคนที่หนึ่ง" });
    b = await take(e, e.users[1], { essay: "คำตอบของคนที่สอง", correct: 1 });
    blank = await take(e, e.users[2], { essay: null });
    running = await start(e, e.users[3]);
  });

  it("the overview lists every assigned student by classroom, seat number, then code, with grading status", async () => {
    const o = await rpc(grader, "grading_overview", { p_exam_id: e.id });
    expect(o.exam).toMatchObject({ id: e.id, total_points: 8, can_grade: true, can_publish: false, results_visible: false });
    expect(o.essay_items).toHaveLength(1);
    expect(o.essay_items[0]).toMatchObject({ id: e.essay.id, points: 5 });
    expect(o.essay_items[0].rubric).toContain("เกณฑ์ลับ");

    const rows = o.students as { student_id: string; seat_no: number | null; grading: string; auto_score: number | null; total_score: number | null; is_final: boolean; full_name: string }[];
    expect(rows).toHaveLength(5);
    expect(rows.slice(0, 2).map((r) => r.student_id)).toEqual([e.users[1].id, e.users[0].id]); // seat 3, seat 12
    expect(rows.slice(2).map((r) => r.seat_no)).toEqual([null, null, null]);
    const of = (u: TestUser) => rows.find((r) => r.student_id === u.id)!;
    expect(of(e.users[0])).toMatchObject({ full_name: e.users[0].fullName, grading: "pending", auto_score: 3, total_score: 3, is_final: false });
    expect(of(e.users[1])).toMatchObject({ grading: "pending", auto_score: 1 });
    expect(of(e.users[2])).toMatchObject({ grading: "nothing_to_grade", auto_score: 3, total_score: 3, is_final: true });
    expect(of(e.users[3])).toMatchObject({ grading: "not_submitted", auto_score: null, total_score: null });
    expect(of(e.users[4])).toMatchObject({ grading: "not_submitted", attempt_status: "not_started" });
  });

  it("only the owner, an assigned grader or an admin can open and grade an answer", async () => {
    const view = await rpc(grader, "grading_attempt", { p_attempt_id: a.attemptId });
    expect(view.student).toMatchObject({ full_name: e.users[0].fullName, student_code: e.users[0].studentCode });
    expect(view.items).toHaveLength(1);
    expect(view.items[0]).toMatchObject({ item_id: e.essay.id, answer: "คำตอบของคนที่หนึ่ง", answered: true, max_points: 5, points: null });

    expect((await refused(proctor, "grading_attempt", { p_attempt_id: a.attemptId })).code).toBe("42501");
    expect((await refused(proctor, "grade_essay", { p_attempt_id: a.attemptId, p_item_id: e.essay.id, p_points: 5 })).code).toBe("42501");
    for (const client of [outsider, a.client, b.client]) {
      expect(["42501", "P0002"]).toContain((await refused(client, "grade_essay", { p_attempt_id: a.attemptId, p_item_id: e.essay.id, p_points: 5 })).code);
      expect(["42501", "P0002"]).toContain((await refused(client, "grading_attempt", { p_attempt_id: a.attemptId })).code);
      expect(["42501", "P0002"]).toContain((await refused(client, "grading_overview", { p_exam_id: e.id })).code);
    }
    expect((await refused(anonClient(), "grade_essay", { p_attempt_id: a.attemptId, p_item_id: e.essay.id, p_points: 5 })).code).toMatch(/42501|PGRST/);
    expect(await sql("select 1 from public.essay_grades where attempt_id = $1", [a.attemptId])).toHaveLength(0);
  });

  it("a score must fit the question; a multiple-choice item, a blank essay or an unsubmitted attempt cannot be graded", async () => {
    for (const points of [-1, 5.01, 6, 2.555]) {
      expect((await refused(grader, "grade_essay", { p_attempt_id: a.attemptId, p_item_id: e.essay.id, p_points: points })).message).toBe("GRADE_POINTS_INVALID");
    }
    expect((await refused(grader, "grade_essay", { p_attempt_id: a.attemptId, p_item_id: e.mcq[0].id, p_points: 1 })).message).toBe("GRADE_ITEM_INVALID");
    expect((await refused(grader, "grade_essay", { p_attempt_id: a.attemptId, p_item_id: uuid(), p_points: 1 })).message).toBe("GRADE_ITEM_INVALID");
    expect((await refused(grader, "grade_essay", { p_attempt_id: blank.attemptId, p_item_id: e.essay.id, p_points: 1 })).message).toBe("GRADE_NO_ANSWER");
    expect((await refused(grader, "grade_essay", { p_attempt_id: running.attemptId, p_item_id: e.essay.id, p_points: 1 })).message).toBe("ATTEMPT_NOT_SUBMITTED");
    expect((await refused(grader, "grade_essay", { p_attempt_id: a.attemptId, p_item_id: e.essay.id, p_points: 1, p_feedback: "ก".repeat(2001) })).message).toBe("GRADE_FEEDBACK_TOO_LONG");
  });

  it("a comment can be saved first and the score later; each save is audit-logged with old and new values", async () => {
    const draft = await grade(grader, a, e, null, { p_feedback: "อ่านแล้ว รอตัดสินคะแนน" });
    expect(draft).toMatchObject({ essay_answered: 1, essay_graded: 0, is_final: false });
    expect((await rpc(grader, "grading_attempt", { p_attempt_id: a.attemptId })).items[0]).toMatchObject({ points: null, feedback: "อ่านแล้ว รอตัดสินคะแนน" });
    expect((await rpc(grader, "grading_overview", { p_exam_id: e.id })).students.find((r: { student_id: string }) => r.student_id === e.users[0].id).grading).toBe("pending");

    const saved = await grade(grader, a, e, 3.5, { p_feedback: "อธิบายได้ดี ขาดตัวอย่าง" });
    expect(saved).toMatchObject({ auto_score: 3, essay_score: 3.5, essay_graded: 1, is_final: true });
    const again = await grade(owner, a, e, 4, { p_feedback: "อธิบายได้ดี ขาดตัวอย่าง" });
    expect(again.essay_score).toBe(4);

    const o = await rpc(owner, "grading_overview", { p_exam_id: e.id });
    const rows = o.students as { student_id: string; grading: string; total_score: number; is_final: boolean }[];
    expect(rows.find((r) => r.student_id === e.users[0].id)).toMatchObject({ grading: "done", total_score: 7, is_final: true });
    expect(rows.find((r) => r.student_id === e.users[1].id)).toMatchObject({ grading: "pending", is_final: false });

    const audit = await sql<{ detail: { from: number | null; to: number | null }; actor_id: string }>(
      "select detail, actor_id from public.audit_logs where action = 'grade.essay' and entity_id = $1 order by id", [a.attemptId]);
    expect(audit.map((x) => [x.detail.from, x.detail.to])).toEqual([[null, null], [null, 3.5], [3.5, 4]]);
    expect(audit[2].actor_id).not.toBe(audit[1].actor_id);
  });

  it("grades and scores cannot be written through the Data API by anyone", async () => {
    for (const client of [a.client, grader, owner, admin]) {
      const insert = await client.from("essay_grades").insert({ attempt_id: b.attemptId, exam_item_id: e.essay.id, points: 5, graded_by: graderUser.id });
      expect(insert.error?.code).toMatch(/42501|PGRST/);
      const update = await client.from("essay_grades").update({ points: 5 }).eq("attempt_id", a.attemptId).select();
      expect(update.error?.code ?? (update.data?.length === 0 ? "none" : "changed")).toMatch(/42501|PGRST|none/);
      const score = await client.from("attempts").update({ auto_score: 99 }).eq("id", a.attemptId).select();
      expect(score.error?.code ?? (score.data?.length === 0 ? "none" : "changed")).toMatch(/42501|PGRST|none/);
      const points = await client.from("attempt_answers").update({ auto_points: 99 }).eq("attempt_id", a.attemptId).select();
      expect(points.error?.code ?? (points.data?.length === 0 ? "none" : "changed")).toMatch(/42501|PGRST|none/);
    }
    expect((await sql<{ points: string }>("select points from public.essay_grades where attempt_id = $1", [a.attemptId]))[0].points).toBe("4.00");
    expect((await sql<{ auto_score: string }>("select auto_score from public.attempts where id = $1", [a.attemptId]))[0].auto_score).toBe("3.00");
    // Students cannot read grades or anyone's attempt rows directly either.
    expect((await a.client.from("essay_grades").select("*")).data ?? []).toHaveLength(0);
    expect((await a.client.from("attempts").select("*")).data ?? []).toHaveLength(0);
    // After submission the student cannot change an answer to earn a different grade.
    const late = await rpc(a.client, "sync_attempt", { p_attempt_id: a.attemptId, p_session_id: a.session, p_answers: [{ item_id: e.essay.id, text: "แก้ทีหลัง", seq: 99 }] });
    expect(late).toMatchObject({ ok: false, reason: "ATTEMPT_SUBMITTED" });
  });
});

describe("result publication", () => {
  let e: Exam, done: Taker, waiting: Taker, blank: Taker, running: Taker;
  const forbiddenWords = /correct|is_correct|model_answer|rubric|แนวคำตอบลับ|เกณฑ์ลับ|option/;
  beforeAll(async () => {
    e = await exam(4);
    done = await take(e, e.users[0], { essay: "ตอบครบ", correct: 1 });
    waiting = await take(e, e.users[1], { essay: "รอตรวจ" });
    blank = await take(e, e.users[2], { essay: null, correct: 0 });
    running = await start(e, e.users[3]);
    await grade(grader, done, e, 4.5, { p_feedback: "ดีมาก" });
  });

  it("results cannot be shown while anyone can still be sitting the paper (review finding 2)", async () => {
    expect((await refused(owner, "set_result_publication", { p_exam_id: e.id, p_action: "release", p_visibility: "per_item" })).message).toBe("RESULT_EXAM_STILL_OPEN");
    // Not by scheduling a time inside the exam window either,
    expect((await refused(owner, "set_result_publication", { p_exam_id: e.id, p_action: "schedule", p_release_at: new Date(Date.now() + 60_000).toISOString() })).message).toBe("RESULT_RELEASE_TIME_INVALID");
    // and not even if the release columns were somehow already set.
    await sql("update public.exams set results_released_at = now(), results_release_at = now() - interval '1 hour' where id = $1", [e.id]);
    expect(await result(done, e)).toMatchObject({ available: false, why: "NOT_RELEASED" });
    expect((await rpc(done.client, "student_exam_list", {})).find((x: { id: string }) => x.id === e.id).result_available).toBe(false);
    expect((await rpc(owner, "grading_overview", { p_exam_id: e.id })).exam.results_visible).toBe(false);
    await sql("update public.exams set results_released_at = null, results_release_at = null where id = $1", [e.id]);

    expect(await result(running, e)).toMatchObject({ available: false, why: "NOT_SUBMITTED" });
    // The owner ends the exam: the student still working is submitted with what was saved.
    await rpc(owner, "close_exam", { p_exam_id: e.id });
  });

  it("before release a student learns nothing, not even through the schedule", async () => {
    const r = await result(done, e);
    expect(r).toMatchObject({ available: false, why: "NOT_RELEASED", attempt_status: "submitted" });
    expect(Object.keys(r).sort()).toEqual(["attempt_status", "available", "exam", "release_at", "server_now", "submitted_at", "why"]);
    expect(JSON.stringify(r)).not.toMatch(/score|points|4\.5/);
    const list = await rpc(done.client, "student_exam_list", {});
    expect(list.find((x: { id: string }) => x.id === e.id).result_available).toBe(false);
  });

  it("only the owner or an admin can publish; a grader, a proctor, another teacher and students cannot", async () => {
    for (const client of [grader, proctor]) {
      expect((await refused(client, "set_result_publication", { p_exam_id: e.id, p_action: "release" })).code).toBe("42501");
    }
    for (const client of [outsider, done.client]) {
      expect(["42501", "P0002"]).toContain((await refused(client, "set_result_publication", { p_exam_id: e.id, p_action: "release" })).code);
    }
    expect((await refused(owner, "set_result_publication", { p_exam_id: e.id, p_action: "publish" })).message).toBe("RESULT_ACTION_INVALID");
    expect((await refused(owner, "set_result_publication", { p_exam_id: e.id, p_action: "schedule", p_release_at: new Date(Date.now() - 1000).toISOString() })).message).toBe("RESULT_RELEASE_TIME_INVALID");
    expect((await refused(owner, "set_result_publication", { p_exam_id: e.id, p_action: "release", p_visibility: "answers" })).message).toBe("RESULT_VISIBILITY_INVALID");
    expect((await result(done, e)).available).toBe(false);
  });

  it("a scheduled release stays hidden until its time, then opens by itself", async () => {
    const at = new Date(Date.now() + 3600_000).toISOString();
    const set = await rpc(owner, "set_result_publication", { p_exam_id: e.id, p_action: "schedule", p_release_at: at });
    expect(set).toMatchObject({ results_visible: false, results_released_at: null });
    const before = await result(done, e);
    expect(before).toMatchObject({ available: false, why: "NOT_RELEASED" });
    expect(new Date(before.release_at).toISOString()).toBe(at);

    // The clock reaches the release time (moved in the database; an exam with attempts allows this column to change).
    await sql("update public.exams set results_release_at = now() - interval '1 second' where id = $1", [e.id]);
    expect((await result(done, e)).available).toBe(true);
    expect((await rpc(done.client, "student_exam_list", {})).find((x: { id: string }) => x.id === e.id).result_available).toBe(true);
    expect((await rpc(owner, "set_result_publication", { p_exam_id: e.id, p_action: "hide" })).results_visible).toBe(false);
    expect((await result(done, e)).available).toBe(false);
  });

  it("total only: final score when every essay is graded, provisional multiple-choice score otherwise, never an answer", async () => {
    await rpc(owner, "set_result_publication", { p_exam_id: e.id, p_action: "release", p_visibility: "total" });

    const final = await result(done, e);
    expect(final).toMatchObject({ available: true, visibility: "total", total_points: 8, is_final: true, auto_score: 1, essay_score: 4.5, score: 5.5, essay_pending: 0, items: null });

    const provisional = await result(waiting, e);
    expect(provisional).toMatchObject({ available: true, is_final: false, auto_score: 3, essay_score: null, score: 3, essay_pending: 1, items: null });

    // A blank essay needs no grading: the result is final straight away.
    expect(await result(blank, e)).toMatchObject({ is_final: true, auto_score: 0, score: 0, essay_pending: 0 });
    // Submitted by the exam being closed, with nothing answered.
    expect(await result(running, e)).toMatchObject({ available: true, is_final: true, score: 0 });

    for (const r of [final, provisional]) expect(JSON.stringify(r)).not.toMatch(forbiddenWords);
    // A comment saved without a score does not make the result final and is not shown.
    await grade(grader, waiting, e, null, { p_feedback: "ร่างความคิดเห็น" });
    expect(JSON.stringify(await result(waiting, e))).not.toContain("ร่างความคิดเห็น");
  });

  it("per question: points for each question and the teacher's comment, but no key, no chosen option, no model answer", async () => {
    await rpc(admin, "set_result_publication", { p_exam_id: e.id, p_action: "release", p_visibility: "per_item" });
    const r = await result(done, e);
    expect(r.items).toHaveLength(3);
    for (const item of r.items) expect(Object.keys(item).sort()).toEqual(["answered", "feedback", "graded", "max_points", "number", "points", "type"]);
    expect(r.items.map((i: { number: number }) => i.number)).toEqual([1, 2, 3]);
    expect(r.items.filter((i: { type: string }) => i.type === "mcq").map((i: { points: number }) => i.points)).toEqual([1, 0]);
    expect(r.items.find((i: { type: string }) => i.type === "essay")).toMatchObject({ points: 4.5, max_points: 5, graded: true, feedback: "ดีมาก" });

    const w = await result(waiting, e);
    expect(w.items.find((i: { type: string }) => i.type === "essay")).toMatchObject({ points: null, graded: false, feedback: null });
    expect(w).toMatchObject({ is_final: false, score: 3 });
    const text = JSON.stringify([r, w]);
    expect(text).not.toMatch(forbiddenWords);
    for (const item of e.items) {
      expect(text).not.toContain(item.id);
      if (item.correct_option_id) expect(text).not.toContain(item.correct_option_id);
    }
  });

  it("a student sees only their own result", async () => {
    const stranger = await signIn(await createTestUser("student"));
    expect((await refused(stranger, "get_my_result", { p_exam_id: e.id })).code).toBe("P0002");
    for (const client of [owner, admin, anonClient()]) {
      expect((await refused(client, "get_my_result", { p_exam_id: e.id })).code).toMatch(/42501|PGRST/);
    }
    // There is no parameter by which to ask for someone else's attempt.
    expect((await result(waiting, e)).score).toBe(3);
    expect((await result(done, e)).score).toBe(5.5);
  });

  it("changing a score after release needs a reason and is recorded", async () => {
    expect((await refused(grader, "grade_essay", { p_attempt_id: done.attemptId, p_item_id: e.essay.id, p_points: 5 })).message).toBe("REASON_REQUIRED");
    expect((await result(done, e)).score).toBe(5.5);
    await grade(grader, done, e, 5, { p_feedback: "ดีมาก", p_reason: "รวมคะแนนผิดในรอบแรก" });
    expect((await result(done, e)).score).toBe(6);
    const [audit] = await sql<{ detail: Record<string, unknown> }>(
      "select detail from public.audit_logs where action = 'grade.essay' and entity_id = $1 order by id desc limit 1", [done.attemptId]);
    expect(audit.detail).toMatchObject({ from: 4.5, to: 5, after_release: true, reason: "รวมคะแนนผิดในรอบแรก" });
    // A first score for a still-ungraded answer needs no reason.
    expect((await grade(grader, waiting, e, 2)).is_final).toBe(true);
    expect(await result(waiting, e)).toMatchObject({ is_final: true, score: 5 });
  });

  it("a cancelled exam shows no result", async () => {
    await rpc(admin, "cancel_exam", { p_exam_id: e.id, p_reason: "ข้อสอบรั่ว ยกเลิกทั้งการสอบ" });
    expect(await result(done, e)).toMatchObject({ available: false, why: "NOT_RELEASED" });
    expect((await refused(owner, "set_result_publication", { p_exam_id: e.id, p_action: "release" })).message).toBe("EXAM_NOT_PUBLISHABLE");
  });
});

describe("device checks", () => {
  const good = { browser: "Chrome 140", os: "ChromeOS", device_type: "desktop", screen: "1366x768", fullscreen_ok: true, visibility_ok: true, storage_ok: true, connection_ok: true, latency_ms: 80, clock_skew_seconds: 2 };
  let e: Exam, s0: SupabaseClient, s1: SupabaseClient;
  beforeAll(async () => {
    e = await exam(3);
    [s0, s1] = await Promise.all([signIn(e.users[0]), signIn(e.users[1])]);
  });

  it("a student records a check for themselves only; staff and anonymous callers cannot", async () => {
    const saved = await rpc(s0, "record_device_check", { p_exam_id: e.id, p_result: good });
    expect(saved).toMatchObject({ ready: true });
    const [row] = await sql<Record<string, unknown>>("select * from public.device_checks where id = $1", [saved.id]);
    expect(row).toMatchObject({ student_id: e.users[0].id, exam_id: e.id, browser: "Chrome 140", os: "ChromeOS", device_type: "desktop", fullscreen_ok: true, connection_ok: true, ready: true });

    for (const client of [owner, admin, anonClient()]) {
      expect((await refused(client, "record_device_check", { p_exam_id: e.id, p_result: good })).code).toMatch(/42501|PGRST/);
    }
    // Not an exam of this student's classroom.
    const other = await exam(1);
    expect((await refused(s0, "record_device_check", { p_exam_id: other.id, p_result: good })).code).toBe("P0002");
    // Nobody writes or reads the table directly as a student.
    expect((await s0.from("device_checks").insert({ student_id: e.users[1].id, fullscreen_ok: true, visibility_ok: true, storage_ok: true, connection_ok: true })).error?.code).toMatch(/42501|PGRST/);
    expect((await s0.from("device_checks").select("*")).data ?? []).toHaveLength(0);
  });

  it("bad input is refused, and only the last 20 checks are kept", async () => {
    for (const bad of [null, [], { ...good, device_type: "fridge" }, { ...good, latency_ms: "fast" }, { ...good, latency_ms: -5 }, { ...good, note: "x".repeat(5000) }]) {
      expect((await refused(s1, "record_device_check", { p_exam_id: null, p_result: bad })).message).toBe("DEVICE_CHECK_INVALID");
    }
    for (let i = 0; i < 23; i++) await rpc(s1, "record_device_check", { p_exam_id: null, p_result: { ...good, latency_ms: i } });
    const rows = await sql<{ latency_ms: number }>("select latency_ms from public.device_checks where student_id = $1 order by id", [e.users[1].id]);
    expect(rows).toHaveLength(20);
    expect(rows.at(-1)!.latency_ms).toBe(22);
  });

  it("the readiness view shows every assigned student with their latest check, to staff of the exam only", async () => {
    await rpc(s1, "record_device_check", { p_exam_id: e.id, p_result: { ...good, browser: "Safari 18", os: "iOS 18.1", device_type: "phone", fullscreen_ok: false } });
    const view = await rpc(proctor, "device_readiness", { p_exam_id: e.id });
    const rows = view.students as { student_id: string; state: string; full_name: string; check: Record<string, unknown> | null }[];
    expect(rows).toHaveLength(3);
    const of = (u: TestUser) => rows.find((r) => r.student_id === u.id)!;
    expect(of(e.users[0])).toMatchObject({ state: "ready", full_name: e.users[0].fullName, check: { browser: "Chrome 140", os: "ChromeOS", fullscreen_ok: true, connection_ok: true, for_this_exam: true } });
    expect(of(e.users[1])).toMatchObject({ state: "needs_fix", check: { device_type: "phone", os: "iOS 18.1", fullscreen_ok: false } });
    expect(of(e.users[2])).toMatchObject({ state: "not_checked", check: null });

    for (const client of [outsider, s0]) {
      expect(["42501", "P0002"]).toContain((await refused(client, "device_readiness", { p_exam_id: e.id })).code);
    }
    // Teachers read checks only through the exam they staff; the table itself is admin-only.
    expect((await owner.from("device_checks").select("*")).data ?? []).toHaveLength(0);
    expect(((await admin.from("device_checks").select("id").eq("student_id", e.users[0].id)).data ?? []).length).toBeGreaterThan(0);
  });
});
