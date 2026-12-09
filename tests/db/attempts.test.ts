import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { createClassroom, createSubject, openExam, approvedExam } from "../helpers/fixtures";
import { loggedIn, type Browser } from "../helpers/http";
import { anonClient, createTestUser, signIn, withPg, type TestUser } from "../helpers/supabase";

/**
 * Exam runtime, called straight against the Data API with each role's real
 * token. Everything here is decided in PostgreSQL; no app code is involved
 * except for arranging an approved exam.
 */

let adminB: Browser, teacherB: Browser;
let admin: SupabaseClient, owner: SupabaseClient, proctor: SupabaseClient, outsider: SupabaseClient;
let proctorUser: TestUser;
let subjectId: string;

const uuid = () => crypto.randomUUID();
const sql = <T = Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withPg(async (db) => (await db.query(text, params)).rows as T[]);
const rpc = async (client: SupabaseClient, fn: string, args: Record<string, unknown>) => {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw Object.assign(new Error(`${fn}: ${error.message}`), { code: error.code, reason: error.message });
  return data;
};
const refused = async (client: SupabaseClient, fn: string, args: Record<string, unknown>) => {
  const { data, error } = await client.rpc(fn, args);
  expect(data, fn).toBeNull();
  return error!;
};

/** A fresh open exam with one student who has started. */
async function scene(policy?: Record<string, unknown>) {
  const user = await createTestUser("student");
  const classroomId = await createClassroom([user]);
  const exam = await openExam(teacherB, adminB, subjectId, classroomId);
  if (policy) {
    const base = { max_unlocks: 3, unlock_code_ttl_seconds: 300, unlock_issuers: "exam_staff", require_fullscreen: true, heartbeat_gap_action: "flag", heartbeat_gap_seconds: 60 };
    await rpc(admin, "set_exam_policy", { p_exam_id: exam.id, p_policy: { ...base, ...policy } });
  }
  const student = await signIn(user);
  const started = await rpc(student, "start_attempt", { p_exam_id: exam.id });
  return { user, classroomId, exam, student, attemptId: started.attempt_id as string, session: started.session_id as string, started };
}
type Scene = Awaited<ReturnType<typeof scene>>;

const paper = (s: Scene, session = s.session) => rpc(s.student, "get_attempt_paper", { p_attempt_id: s.attemptId, p_session_id: session });
const sync = (s: Scene, answers: unknown[] = [], session = s.session) =>
  rpc(s.student, "sync_attempt", { p_attempt_id: s.attemptId, p_session_id: session, p_answers: answers });
const violate = (s: Scene, type = "tab_hidden", session = s.session, id = uuid()) =>
  rpc(s.student, "report_violation", { p_attempt_id: s.attemptId, p_session_id: session, p_type: type, p_client_event_id: id });
const issue = (s: Scene, client = owner) => rpc(client, "issue_unlock_code", { p_attempt_id: s.attemptId });
/** The page session the attempt currently accepts (it changes on every entry and unlock). */
const current = async (attemptId: string) => (await sql<{ session_id: string }>("select session_id from public.attempts where id = $1", [attemptId]))[0].session_id;
const redeem = async (s: Scene, code: string) =>
  rpc(s.student, "redeem_unlock_code", { p_attempt_id: s.attemptId, p_session_id: await current(s.attemptId), p_code: code });
const answers = (s: Scene) =>
  sql("select exam_item_id, selected_option_id, essay_text, client_seq from public.attempt_answers where attempt_id = $1 order by exam_item_id", [s.attemptId]);
const events = async (s: Scene) => (await sql<{ type: string }>("select type from public.attempt_events where attempt_id = $1 order by id", [s.attemptId])).map((e) => e.type);
const row = async (s: Scene) => (await sql<{ status: string; unlock_count: number; violation_count: number; auto_score: string | null; submit_reason: string | null; deadline_at: Date; session_id: string }>(
  "select status, unlock_count, violation_count, auto_score, submit_reason, deadline_at, session_id from public.attempts where id = $1", [s.attemptId]))[0];
/** Lock, get a code from the teacher, unlock; returns the new session. */
async function lockAndUnlock(s: Scene) {
  expect((await violate(s)).status).toBe("locked");
  const { code } = await issue(s);
  const r = await redeem(s, code);
  expect(r.ok).toBe(true);
  s.session = r.session_id;
  return r;
}
/** Item ids, with the correct option of each MCQ (read as superuser). */
const key = (s: Scene) =>
  sql<{ id: string; type: string; points: string; correct_option_id: string | null; options: { id: string }[] }>(
    `select i.id, i.type, i.points, k.correct_option_id, i.content -> 'options' as options
       from public.attempts a join public.exam_items i on i.exam_version_id = a.exam_version_id
       join public.exam_item_keys k on k.exam_item_id = i.id where a.id = $1 order by i.position`, [s.attemptId]);

beforeAll(async () => {
  const [a, t, p, o] = await Promise.all([
    createTestUser("academic_admin"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("teacher"),
  ]);
  proctorUser = p;
  subjectId = await createSubject();
  [adminB, teacherB] = await Promise.all([loggedIn(a), loggedIn(t)]);
  [admin, owner, proctor, outsider] = await Promise.all([signIn(a), signIn(t), signIn(p), signIn(o)]);
});

describe("1–2. starting and loading the paper", () => {
  let s: Scene;
  beforeAll(async () => { s = await scene(); });

  it("starts from the approved version with a server-set deadline", async () => {
    expect(s.started).toMatchObject({ ok: true, status: "in_progress", resumed: false, unlocks_used: 0, max_unlocks: 3 });
    const [a] = await sql<{ exam_version_id: string; seconds: number }>(
      "select exam_version_id, extract(epoch from deadline_at - started_at)::int as seconds from public.attempts where id = $1", [s.attemptId]);
    expect(a.exam_version_id).toBe(s.exam.versionId);
    expect(a.seconds).toBe(3600);
  });

  it("the paper has every item, shuffled per attempt, and nothing about the key", async () => {
    const p = await paper(s);
    expect(p.ok).toBe(true);
    expect(p.items).toHaveLength(3);
    for (const item of p.items) {
      expect(Object.keys(item).sort()).toEqual(["id", "options", "points", "stem", "type"]);
      for (const option of item.options) expect(Object.keys(option).sort()).toEqual(["body", "id"]);
    }
    const text = JSON.stringify(p);
    expect(text).not.toMatch(/correct|is_correct|model_answer|rubric|แนวคำตอบลับ|เกณฑ์ลับ/);
    const keys = await key(s);
    expect(p.items.map((i: { id: string }) => i.id).sort()).toEqual(keys.map((k) => k.id).sort());
    // Same attempt → same order every time.
    expect((await paper(s)).items.map((i: { id: string }) => i.id)).toEqual(p.items.map((i: { id: string }) => i.id));
  });

  it("refuses to start outside the window, before approval, or for a student of another classroom", async () => {
    const user = await createTestUser("student");
    const classroomId = await createClassroom([user]);
    const student = await signIn(user);
    const future = await approvedExam(teacherB, adminB, subjectId, classroomId);
    expect((await refused(student, "start_attempt", { p_exam_id: future.id })).message).toBe("EXAM_NOT_OPEN_YET");

    const ended = await openExam(teacherB, adminB, subjectId, classroomId);
    await sql("update public.exams set opens_at = now() - interval '3 hours', closes_at = now() - interval '1 minute' where id = $1", [ended.id]);
    expect((await refused(student, "start_attempt", { p_exam_id: ended.id })).message).toBe("EXAM_WINDOW_ENDED");

    // Not in the classroom: the exam does not exist for this student.
    expect((await refused(student, "start_attempt", { p_exam_id: s.exam.id })).code).toBe("P0002");
    expect(await sql("select 1 from public.attempts where student_id = $1", [user.id])).toEqual([]);
  });

  it("starting twice in parallel creates one attempt", async () => {
    const user = await createTestUser("student");
    const exam = await openExam(teacherB, adminB, subjectId, await createClassroom([user]));
    const student = await signIn(user);
    const results = await Promise.all(Array.from({ length: 10 }, () => student.rpc("start_attempt", { p_exam_id: exam.id })));
    expect(results.every((r) => r.error === null)).toBe(true);
    expect(new Set(results.map((r) => r.data.attempt_id)).size).toBe(1);
    expect(await sql("select 1 from public.attempts where exam_id = $1", [exam.id])).toHaveLength(1);
  });
});

describe("3–4. saving answers and repeated sends", () => {
  let s: Scene;
  let items: Awaited<ReturnType<typeof key>>;
  beforeAll(async () => { s = await scene(); items = await key(s); });

  it("saves answers and reports them accepted", async () => {
    const [m1, , essay] = items;
    const r = await sync(s, [{ item_id: m1.id, option_id: m1.options[0].id, seq: 1 }, { item_id: essay.id, text: "คำตอบอัตนัย", seq: 1 }]);
    expect(r).toMatchObject({ ok: true, status: "in_progress" });
    expect(r.accepted).toHaveLength(2);
    expect(await answers(s)).toHaveLength(2);
  });

  it("is idempotent: resending the same or an older sequence changes nothing and is still acknowledged", async () => {
    const [m1] = items;
    await sync(s, [{ item_id: m1.id, option_id: m1.options[1].id, seq: 5 }]);
    const before = await answers(s);
    const resend = await sync(s, [{ item_id: m1.id, option_id: m1.options[1].id, seq: 5 }]);
    const stale = await sync(s, [{ item_id: m1.id, option_id: m1.options[2].id, seq: 3 }]);
    expect(resend.accepted).toEqual([{ item_id: m1.id, seq: 5 }]);
    expect(stale.accepted).toEqual([{ item_id: m1.id, seq: 3 }]); // superseded, safe to drop from the queue
    expect(await answers(s)).toEqual(before);
    expect(before.find((a) => a.exam_item_id === m1.id)?.selected_option_id).toBe(m1.options[1].id);
  });

  it("rejects answers for items or options that are not on this paper", async () => {
    const [m1, m2, essay] = items;
    const before = await answers(s);
    const bad = [
      [{ item_id: uuid(), option_id: m1.options[0].id, seq: 9 }],
      [{ item_id: m1.id, option_id: m2.options[0].id, seq: 9 }],
      [{ item_id: essay.id, option_id: m1.options[0].id, seq: 9 }],
      [{ item_id: m1.id, text: "essay on an mcq", seq: 9 }],
      [{ item_id: m1.id, option_id: m1.options[0].id }],
      [{ item_id: m1.id, option_id: m1.options[0].id, seq: 9 }, { item_id: m1.id, option_id: m1.options[1].id, seq: 10 }],
    ];
    for (const payload of bad) {
      const error = await refused(s.student, "sync_attempt", { p_attempt_id: s.attemptId, p_session_id: s.session, p_answers: payload });
      expect(error.code).toBe("22023");
    }
    expect(await answers(s)).toEqual(before);
  });

  it("a cleared answer is stored as cleared", async () => {
    const [m1] = items;
    await sync(s, [{ item_id: m1.id, option_id: null, seq: 20 }]);
    expect((await answers(s)).find((a) => a.exam_item_id === m1.id)?.selected_option_id).toBeNull();
  });

  it("submit is idempotent, grades multiple choice correctly, and never returns a score", async () => {
    const [m1, m2] = items;
    await sync(s, [{ item_id: m1.id, option_id: m1.correct_option_id, seq: 30 }, { item_id: m2.id, option_id: m2.options.find((o) => o.id !== m2.correct_option_id)!.id, seq: 30 }]);
    const submitKey = uuid();
    const results = await Promise.all(Array.from({ length: 20 }, () => s.student.rpc("submit_attempt", { p_attempt_id: s.attemptId, p_session_id: s.session, p_idempotency_key: submitKey })));
    expect(results.every((r) => r.error === null && r.data.ok && r.data.status === "submitted")).toBe(true);
    expect(results.filter((r) => r.data.already_submitted === false)).toHaveLength(1);
    for (const r of results) expect(JSON.stringify(r.data)).not.toMatch(/score|points|correct/);

    expect((await events(s)).filter((e) => e === "submitted")).toHaveLength(1);
    const a = await row(s);
    expect(a).toMatchObject({ status: "submitted", submit_reason: "student" });
    expect(Number(a.auto_score)).toBe(Number(m1.points)); // first right, second wrong, essay ungraded
    const graded = await sql<{ exam_item_id: string; auto_points: string | null }>("select exam_item_id, auto_points from public.attempt_answers where attempt_id = $1", [s.attemptId]);
    expect(Number(graded.find((g) => g.exam_item_id === m1.id)!.auto_points)).toBe(Number(m1.points));
    expect(Number(graded.find((g) => g.exam_item_id === m2.id)!.auto_points)).toBe(0);
  });

  it("after submission nothing more is accepted and the paper is gone", async () => {
    const [m1] = items;
    const before = await answers(s);
    const r = await sync(s, [{ item_id: m1.id, option_id: m1.options[3].id, seq: 99 }]);
    expect(r).toMatchObject({ ok: false, reason: "ATTEMPT_SUBMITTED", accepted: [] });
    expect((await paper(s)).items).toBeNull();
    expect((await violate(s)).ok).toBe(false);
    expect(await answers(s)).toEqual(before);
  });
});

describe("5. the server clock decides", () => {
  it("after the deadline the server stops accepting answers and submits what was saved", async () => {
    const s = await scene();
    const [m1, m2] = await key(s);
    await sync(s, [{ item_id: m1.id, option_id: m1.correct_option_id, seq: 1 }]);
    const saved = await answers(s);
    await sql("update public.attempts set deadline_at = now() - interval '1 second' where id = $1", [s.attemptId]);

    const late = await sync(s, [{ item_id: m2.id, option_id: m2.correct_option_id, seq: 2 }]);
    expect(late).toMatchObject({ ok: false, reason: "ATTEMPT_SUBMITTED", status: "submitted", accepted: [] });
    expect(await answers(s)).toEqual(saved);
    expect(await row(s)).toMatchObject({ status: "submitted", submit_reason: "timeout" });
    expect(Number((await row(s)).auto_score)).toBe(Number(m1.points));
  });

  it("timestamps sent by the client are ignored", async () => {
    const s = await scene();
    const before = await row(s);
    await s.student.rpc("sync_attempt", { p_attempt_id: s.attemptId, p_session_id: s.session, p_answers: [], deadline_at: "2099-01-01" } as never);
    await violate(s, "tab_hidden", s.session);
    await s.student.rpc("report_violation", { p_attempt_id: s.attemptId, p_session_id: s.session, p_type: "tab_hidden", p_client_event_id: uuid(), p_detail: { deadline_at: "2099-01-01", now: "1999-01-01" } });
    expect((await row(s)).deadline_at).toEqual(before.deadline_at);
  });

  it("the timer keeps running while locked: a locked attempt past its deadline is submitted, not unlocked", async () => {
    const s = await scene();
    await violate(s);
    const { code } = await issue(s);
    await sql("update public.attempts set deadline_at = now() - interval '1 second' where id = $1", [s.attemptId]);
    const r = await redeem(s, code);
    expect(r).toMatchObject({ ok: false, status: "submitted" });
    expect(await row(s)).toMatchObject({ status: "submitted", submit_reason: "timeout", unlock_count: 0 });
  });

  it("the background job closes attempts nobody touches", async () => {
    const s = await scene();
    await sql("update public.attempts set deadline_at = now() - interval '1 second' where id = $1", [s.attemptId]);
    expect((await s.student.rpc("finalize_expired_attempts")).error).not.toBeNull(); // not callable by users
    await sql("select public.finalize_expired_attempts()");
    expect(await row(s)).toMatchObject({ status: "submitted", submit_reason: "timeout" });
  });

  it("an admin can add time for one student, with a reason, and the change is recorded", async () => {
    const s = await scene();
    const before = (await row(s)).deadline_at;
    expect((await refused(owner, "extend_attempt", { p_attempt_id: s.attemptId, p_minutes: 10, p_reason: "ไฟดับ" })).code).toBe("42501");
    expect((await refused(s.student, "extend_attempt", { p_attempt_id: s.attemptId, p_minutes: 10, p_reason: "ขอเวลาเพิ่ม" })).code).toBe("42501");
    expect((await refused(admin, "extend_attempt", { p_attempt_id: s.attemptId, p_minutes: 10, p_reason: " " })).message).toBe("REASON_REQUIRED");
    expect((await refused(admin, "extend_attempt", { p_attempt_id: s.attemptId, p_minutes: 0, p_reason: "ไฟดับ" })).message).toBe("EXTEND_MINUTES_INVALID");
    expect((await row(s)).deadline_at).toEqual(before);

    await rpc(admin, "extend_attempt", { p_attempt_id: s.attemptId, p_minutes: 10, p_reason: "ไฟดับ 10 นาที" });
    expect((await row(s)).deadline_at.getTime() - before.getTime()).toBe(600_000);
    const [event] = await sql<{ detail: Record<string, unknown> }>("select detail from public.attempt_events where attempt_id = $1 and type = 'time_extended'", [s.attemptId]);
    expect(event.detail).toMatchObject({ minutes: 10, reason: "ไฟดับ 10 นาที" });
    const [audit] = await sql<{ detail: Record<string, unknown> }>("select detail from public.audit_logs where action = 'attempt.extend' and entity_id = $1", [s.attemptId]);
    expect(audit.detail).toMatchObject({ minutes: 10, reason: "ไฟดับ 10 นาที" });
  });
});

describe("6. dropping out and coming back", () => {
  it("re-entering (refresh, reopened browser, another device) locks the attempt, keeps the answers and replaces the old session", async () => {
    const s = await scene();
    const [m1] = await key(s);
    await sync(s, [{ item_id: m1.id, option_id: m1.options[2].id, seq: 1 }]);
    const oldSession = s.session;
    // (A doubled start request in the first seconds is not a re-entry; move past that.)
    await sql("update public.attempts set started_at = started_at - interval '1 minute' where id = $1", [s.attemptId]);

    const again = await rpc(s.student, "start_attempt", { p_exam_id: s.exam.id });
    expect(again).toMatchObject({ ok: true, resumed: true, attempt_id: s.attemptId, status: "locked", unlocks_used: 0 });
    expect(again.session_id).not.toBe(oldSession);
    expect(await row(s)).toMatchObject({ status: "locked", violation_count: 1 });
    expect(await events(s)).toEqual(expect.arrayContaining(["page_reentry", "locked", "resumed"]));

    // The browser's own late report of the same refresh is recorded but is not a second violation.
    s.session = again.session_id;
    expect((await violate(s)).status).toBe("locked");
    expect(await row(s)).toMatchObject({ status: "locked", violation_count: 1 });

    // The teacher's code is the only way back; the answers are all there.
    const { code } = await issue(s);
    const unlocked = await redeem(s, code);
    expect(unlocked).toMatchObject({ ok: true, status: "in_progress", unlocks_used: 1 });
    s.session = unlocked.session_id;
    const p = await paper(s);
    expect(p.answers).toEqual([{ item_id: m1.id, option_id: m1.options[2].id, text: null, seq: 1 }]);

    // The other browser is refused everywhere, and that is recorded.
    const stale = await sync(s, [{ item_id: m1.id, option_id: m1.options[0].id, seq: 2 }], oldSession);
    expect(stale).toMatchObject({ ok: false, reason: "SESSION_REPLACED", accepted: [] });
    expect((await paper(s, oldSession)).reason).toBe("SESSION_REPLACED");
    expect((await paper(s, oldSession)).items).toBeUndefined();
    expect((await violate(s, "tab_hidden", oldSession)).reason).toBe("SESSION_REPLACED");
    expect(await events(s)).toContain("session_takeover");
    expect(await row(s)).toMatchObject({ status: "in_progress", violation_count: 1 });
    expect((await answers(s))[0].selected_option_id).toBe(m1.options[2].id);
  });

  it("a long silence is recorded as an event; by default it does not lock", async () => {
    const s = await scene();
    await sql("update public.attempts set last_seen_at = now() - interval '5 minutes' where id = $1", [s.attemptId]);
    expect((await sync(s)).status).toBe("in_progress");
    expect(await events(s)).toContain("heartbeat_gap");
    await sync(s);
    expect((await events(s)).filter((e) => e === "heartbeat_gap")).toHaveLength(1);
  });

  it("with the policy set to lock, a long silence locks on return", async () => {
    const s = await scene({ heartbeat_gap_action: "lock", heartbeat_gap_seconds: 30 });
    await sql("update public.attempts set last_seen_at = now() - interval '2 minutes' where id = $1", [s.attemptId]);
    expect(await sync(s)).toMatchObject({ ok: false, status: "locked" });
  });
});

describe("7–8. tab switching and leaving fullscreen", () => {
  it.each(["tab_hidden", "window_blur", "fullscreen_exit"])("%s locks the attempt and blocks reading and writing", async (type) => {
    const s = await scene();
    const [m1] = await key(s);
    await sync(s, [{ item_id: m1.id, option_id: m1.options[1].id, seq: 1 }]);
    const saved = await answers(s);

    const r = await violate(s, type);
    expect(r).toMatchObject({ ok: true, status: "locked", unlocks_used: 0 });
    expect(await sync(s, [{ item_id: m1.id, option_id: m1.options[0].id, seq: 2 }])).toMatchObject({ ok: false, reason: "ATTEMPT_LOCKED", accepted: [] });
    const p = await paper(s);
    expect(p).toMatchObject({ status: "locked", items: null, answers: null });
    expect(await answers(s)).toEqual(saved);

    const [event] = await sql<{ type: string; created_at: Date; ip: string | null }>("select type, created_at from public.attempt_events where attempt_id = $1 and type = $2", [s.attemptId, type]);
    expect(Math.abs(event.created_at.getTime() - Date.now())).toBeLessThan(60_000); // server time
  });

  it("the same event sent twice counts once; further events while locked are recorded without changing state", async () => {
    const s = await scene();
    const id = uuid();
    await violate(s, "tab_hidden", s.session, id);
    await violate(s, "tab_hidden", s.session, id);
    expect(await row(s)).toMatchObject({ status: "locked", violation_count: 1 });
    // Policy since Day 4: one lock is one violation. What arrives while the attempt is
    // already locked is kept in the history but does not count again.
    await violate(s, "window_blur");
    expect(await row(s)).toMatchObject({ status: "locked", violation_count: 1, unlock_count: 0 });
    expect(await events(s)).toEqual(expect.arrayContaining(["tab_hidden", "locked", "window_blur"]));
    expect((await events(s)).filter((e) => e === "locked")).toHaveLength(1);
  });

  it("leaving fullscreen is only recorded when the policy does not require fullscreen", async () => {
    const s = await scene({ require_fullscreen: false });
    expect((await violate(s, "fullscreen_exit")).status).toBe("in_progress");
    expect(await events(s)).toContain("fullscreen_exit");
    expect((await violate(s, "tab_hidden")).status).toBe("locked");
  });

  it("unknown event types are refused", async () => {
    const s = await scene();
    expect((await refused(s.student, "report_violation", { p_attempt_id: s.attemptId, p_session_id: s.session, p_type: "cheated", p_client_event_id: uuid() })).code).toBe("22023");
  });
});

describe("9–10. unlock codes", () => {
  it("only staff assigned to this exam can issue a code, and only while locked", async () => {
    const s = await scene();
    expect((await refused(owner, "issue_unlock_code", { p_attempt_id: s.attemptId })).message).toBe("ATTEMPT_NOT_LOCKED");
    await violate(s);

    expect((await refused(outsider, "issue_unlock_code", { p_attempt_id: s.attemptId })).code).toBe("P0002");
    expect((await refused(proctor, "issue_unlock_code", { p_attempt_id: s.attemptId })).code).toBe("P0002");
    expect((await refused(s.student, "issue_unlock_code", { p_attempt_id: s.attemptId })).code).toBe("42501");
    expect((await anonClient().rpc("issue_unlock_code", { p_attempt_id: s.attemptId })).error).not.toBeNull();

    // Assigned as a grader only: may look, may not issue codes.
    await rpc(owner, "set_exam_staff", { p_exam_id: s.exam.id, p_staff: [{ teacher_id: proctorUser.id, duty: "grader" }] });
    expect((await refused(proctor, "issue_unlock_code", { p_attempt_id: s.attemptId })).code).toBe("42501");
    // Assigned as a proctor: allowed.
    await rpc(owner, "set_exam_staff", { p_exam_id: s.exam.id, p_staff: [{ teacher_id: proctorUser.id, duty: "proctor" }] });
    const issued = await issue(s, proctor);
    expect(issued.code).toMatch(/^[0-9]{6}$/);
    expect(issued).toMatchObject({ unlocks_used: 0, max_unlocks: 3 });

    // Stored hashed, bound to student, exam and attempt, with an expiry.
    const [stored] = await sql<{ code_hash: string; student_id: string; exam_id: string; seconds: number }>(
      "select code_hash, student_id, exam_id, extract(epoch from expires_at - issued_at)::int as seconds from public.unlock_codes where attempt_id = $1 and revoked_at is null", [s.attemptId]);
    expect(stored).toMatchObject({ student_id: s.user.id, exam_id: s.exam.id, seconds: 300 });
    expect(stored.code_hash).not.toContain(issued.code);
    expect(stored.code_hash).toHaveLength(64);
    for (const client of [owner, proctor, admin, s.student]) expect((await client.from("unlock_codes").select("*")).data ?? []).toEqual([]);
  });

  it("with the policy set to admin only, teachers cannot issue codes", async () => {
    const s = await scene({ unlock_issuers: "admin_only" });
    await violate(s);
    expect((await refused(owner, "issue_unlock_code", { p_attempt_id: s.attemptId })).code).toBe("42501");
    expect((await issue(s, admin)).code).toMatch(/^[0-9]{6}$/);
  });

  it("a wrong code, an expired code, a reused code and another attempt's code are all refused", async () => {
    const s = await scene();
    const other = await scene();
    await violate(s);
    await violate(other);
    const otherCode = (await issue(other)).code;
    const { code } = await issue(s);
    const wrong = code === "000000" ? "000001" : "000000";

    expect(await redeem(s, wrong)).toMatchObject({ ok: false, reason: "UNLOCK_CODE_INVALID", status: "locked" });
    if (otherCode !== code) expect(await redeem(s, otherCode)).toMatchObject({ ok: false, status: "locked" });
    expect(await redeem(s, "12ab")).toMatchObject({ ok: false, status: "locked" });

    // Expired.
    await sql("update public.unlock_codes set expires_at = now() - interval '1 second' where attempt_id = $1", [s.attemptId]);
    expect(await redeem(s, code)).toMatchObject({ ok: false, reason: "UNLOCK_CODE_INVALID", status: "locked" });

    // A new code works once.
    const fresh = (await issue(s)).code;
    const ok = await redeem(s, fresh);
    expect(ok).toMatchObject({ ok: true, status: "in_progress", unlocks_used: 1 });
    s.session = ok.session_id;
    expect(await redeem(s, fresh)).toMatchObject({ ok: false, reason: "ATTEMPT_NOT_LOCKED" });

    // Locked again: the used code does not work a second time.
    await violate(s);
    expect(await redeem(s, fresh)).toMatchObject({ ok: false, reason: "UNLOCK_CODE_INVALID", status: "locked" });
    expect(await row(s)).toMatchObject({ status: "locked", unlock_count: 1 });
    expect((await events(s)).filter((e) => e === "unlock_failed").length).toBeGreaterThanOrEqual(4);
  });

  it("issuing a new code kills the earlier one; five wrong tries kill a code", async () => {
    const s = await scene();
    await violate(s);
    const first = (await issue(s)).code;
    const second = (await issue(s)).code;
    if (first !== second) expect((await redeem(s, first)).ok).toBe(false);

    const wrong = second === "999999" ? "999998" : "999999";
    for (let i = 0; i < 4; i++) await redeem(s, wrong);
    expect(await redeem(s, wrong)).toMatchObject({ ok: false });
    expect(await redeem(s, second)).toMatchObject({ ok: false, reason: "UNLOCK_CODE_INVALID", status: "locked" });
    expect(await row(s)).toMatchObject({ status: "locked", unlock_count: 0 });
  });

  it("20 parallel redemptions of one valid code unlock exactly once", async () => {
    const s = await scene();
    await violate(s);
    const { code } = await issue(s);
    const session = await current(s.attemptId);
    const results = await Promise.all(Array.from({ length: 20 }, () => s.student.rpc("redeem_unlock_code", { p_attempt_id: s.attemptId, p_session_id: session, p_code: code })));
    expect(results.every((r) => r.error === null)).toBe(true);
    expect(results.filter((r) => r.data.ok)).toHaveLength(1);
    expect(await row(s)).toMatchObject({ status: "in_progress", unlock_count: 1 });
    expect((await events(s)).filter((e) => e === "unlocked")).toHaveLength(1);
  });

  it("student A cannot read, sync, report, unlock or submit student B's attempt", async () => {
    const a = await scene();
    const b = await scene();
    await violate(b);
    const { code } = await issue(b);
    for (const [fn, args] of [
      ["get_attempt_paper", { p_attempt_id: b.attemptId, p_session_id: b.session }],
      ["sync_attempt", { p_attempt_id: b.attemptId, p_session_id: b.session, p_answers: [] }],
      ["report_violation", { p_attempt_id: b.attemptId, p_session_id: b.session, p_type: "tab_hidden", p_client_event_id: uuid() }],
      ["redeem_unlock_code", { p_attempt_id: b.attemptId, p_session_id: b.session, p_code: code }],
      ["submit_attempt", { p_attempt_id: b.attemptId, p_session_id: b.session, p_idempotency_key: uuid() }],
    ] as const) {
      expect((await refused(a.student, fn, args)).code, fn).toBe("P0002");
    }
    expect(await row(b)).toMatchObject({ status: "locked", unlock_count: 0, violation_count: 1 });
  });
});

describe("11–12. three unlocks, then suspension", () => {
  it("violations 1–3 lock, each needing a new code; the 4th suspends; answers survive every step", async () => {
    const s = await scene();
    const [m1, m2, essay] = await key(s);
    await sync(s, [{ item_id: m1.id, option_id: m1.correct_option_id, seq: 1 }, { item_id: essay.id, text: "เขียนไว้ก่อนถูกล็อก", seq: 1 }]);
    const saved = await answers(s);

    for (let n = 1; n <= 3; n++) {
      const r = await lockAndUnlock(s);
      expect(r).toMatchObject({ status: "in_progress", unlocks_used: n, max_unlocks: 3 });
      expect(await answers(s)).toEqual(saved);
    }
    const fourth = await violate(s);
    expect(fourth).toMatchObject({ ok: true, status: "suspended", unlocks_used: 3 });
    expect(await answers(s)).toEqual(saved);

    // Suspended: no code can be issued, nothing is accepted, nothing can be read, no submit.
    expect((await refused(owner, "issue_unlock_code", { p_attempt_id: s.attemptId })).message).toBe("ATTEMPT_NOT_LOCKED");
    expect((await refused(admin, "issue_unlock_code", { p_attempt_id: s.attemptId })).message).toBe("ATTEMPT_NOT_LOCKED");
    expect(await sync(s, [{ item_id: m2.id, option_id: m2.correct_option_id, seq: 5 }])).toMatchObject({ ok: false, reason: "ATTEMPT_SUSPENDED", accepted: [] });
    expect((await paper(s)).items).toBeNull();
    expect(await rpc(s.student, "submit_attempt", { p_attempt_id: s.attemptId, p_session_id: await current(s.attemptId), p_idempotency_key: uuid() })).toMatchObject({ ok: false, reason: "ATTEMPT_SUSPENDED" });
    expect(await rpc(s.student, "start_attempt", { p_exam_id: s.exam.id })).toMatchObject({ status: "suspended" });
    expect(await answers(s)).toEqual(saved);
    expect(await row(s)).toMatchObject({ status: "suspended", unlock_count: 3 });

    const history = await events(s);
    expect(history.filter((e) => e === "locked")).toHaveLength(3);
    expect(history.filter((e) => e === "unlocked")).toHaveLength(3);
    expect(history.filter((e) => e === "suspended")).toHaveLength(1);
  });

  it("with max_unlocks = 0 the first violation suspends; with 1, the second", async () => {
    const zero = await scene({ max_unlocks: 0 });
    expect((await violate(zero)).status).toBe("suspended");
    const one = await scene({ max_unlocks: 1 });
    await lockAndUnlock(one);
    expect((await violate(one)).status).toBe("suspended");
  });

  it("nobody can raise the limit: not the teacher, and not above 3 for anyone", async () => {
    const s = await scene();
    const policy = { max_unlocks: 3, unlock_code_ttl_seconds: 300, unlock_issuers: "exam_staff", require_fullscreen: true, heartbeat_gap_action: "flag", heartbeat_gap_seconds: 60 };
    expect((await refused(owner, "set_exam_policy", { p_exam_id: s.exam.id, p_policy: policy })).code).toBe("42501");
    expect((await refused(admin, "set_exam_policy", { p_exam_id: s.exam.id, p_policy: { ...policy, max_unlocks: 4 } })).code).toBe("22023");
    await expect(sql("update public.attempts set unlock_count = 4 where id = $1", [s.attemptId])).rejects.toThrow(/check/);
    const direct = await owner.from("attempts").update({ unlock_count: 0, status: "in_progress" }).eq("id", s.attemptId).select();
    expect(direct.error !== null || (direct.data ?? []).length === 0).toBe(true);
  });
});

describe("13. reinstating a suspended attempt", () => {
  it("only an admin, only with a reason; answers are kept and it is audit-logged", async () => {
    const s = await scene({ max_unlocks: 0 });
    const [m1] = await key(s);
    await sync(s, [{ item_id: m1.id, option_id: m1.options[1].id, seq: 1 }]);
    const saved = await answers(s);
    await violate(s);

    expect((await refused(owner, "reinstate_attempt", { p_attempt_id: s.attemptId, p_reason: "เครื่องค้าง" })).code).toBe("42501");
    expect((await refused(s.student, "reinstate_attempt", { p_attempt_id: s.attemptId, p_reason: "ขอสอบต่อ" })).code).toBe("42501");
    expect((await refused(admin, "reinstate_attempt", { p_attempt_id: s.attemptId, p_reason: "" })).message).toBe("REASON_REQUIRED");
    expect((await row(s)).status).toBe("suspended");

    const r = await rpc(admin, "reinstate_attempt", { p_attempt_id: s.attemptId, p_reason: "แจ้งเตือนของระบบปฏิบัติการเด้งขึ้นมาเอง" });
    expect(r.status).toBe("in_progress");
    expect(await answers(s)).toEqual(saved);
    const [audit] = await sql<{ detail: Record<string, unknown>; actor_role: string }>("select detail, actor_role from public.audit_logs where action = 'attempt.reinstate' and entity_id = $1", [s.attemptId]);
    expect(audit).toMatchObject({ actor_role: "academic_admin", detail: { reason: "แจ้งเตือนของระบบปฏิบัติการเด้งขึ้นมาเอง", student_id: s.user.id } });
    expect(await events(s)).toContain("reinstated");

    // The student continues from the same answers with a new session.
    const again = await rpc(s.student, "start_attempt", { p_exam_id: s.exam.id });
    s.session = again.session_id;
    expect((await paper(s)).answers).toHaveLength(1);
    expect((await sync(s, [{ item_id: m1.id, option_id: m1.options[0].id, seq: 2 }])).ok).toBe(true);
    expect((await refused(admin, "reinstate_attempt", { p_attempt_id: s.attemptId, p_reason: "ซ้ำ" + "ๆ" })).message).toBe("ATTEMPT_NOT_SUSPENDED");
  });

  it("a suspended attempt whose time is over cannot be reinstated until time is added; or it can be accepted as submitted", async () => {
    const s = await scene({ max_unlocks: 0 });
    const [m1] = await key(s);
    await sync(s, [{ item_id: m1.id, option_id: m1.correct_option_id, seq: 1 }]);
    await violate(s);
    await sql("update public.attempts set deadline_at = now() - interval '1 minute' where id = $1", [s.attemptId]);
    // Suspended attempts are not auto-submitted: they wait for the admin's decision.
    await sql("select public.finalize_expired_attempts()");
    expect((await row(s)).status).toBe("suspended");
    expect((await refused(admin, "reinstate_attempt", { p_attempt_id: s.attemptId, p_reason: "ตรวจสอบแล้ว" })).message).toBe("ATTEMPT_TIME_OVER");

    expect((await refused(owner, "finalize_suspended_attempt", { p_attempt_id: s.attemptId, p_reason: "รับคำตอบ" })).code).toBe("42501");
    const r = await rpc(admin, "finalize_suspended_attempt", { p_attempt_id: s.attemptId, p_reason: "รับคำตอบที่บันทึกไว้" });
    expect(r.status).toBe("submitted");
    expect(await row(s)).toMatchObject({ status: "submitted", submit_reason: "admin" });
    expect(Number((await row(s)).auto_score)).toBe(Number(m1.points));
  });
});

describe("14. the paper cannot change once a student has started", () => {
  let s: Scene;
  beforeAll(async () => { s = await scene(); });

  it("the exam cannot be withdrawn, edited or archived by its owner or by an admin", async () => {
    for (const client of [owner, admin]) {
      expect((await refused(client, "reopen_exam", { p_exam_id: s.exam.id })).message).toBe("EXAM_HAS_ATTEMPTS");
      expect((await refused(client, "save_exam", { p_id: s.exam.id, p_exam: { subject_id: subjectId, title: "แก้" } })).message).toBe("EXAM_NOT_EDITABLE");
      expect((await refused(client, "set_exam_questions", { p_exam_id: s.exam.id, p_items: [] })).message).toBe("EXAM_NOT_EDITABLE");
      expect((await refused(client, "archive_exam", { p_exam_id: s.exam.id })).message).toBe("EXAM_NOT_EDITABLE");
    }
    expect((await sql<{ status: string; approved_version_id: string }>("select status, approved_version_id from public.exams where id = $1", [s.exam.id]))[0])
      .toEqual({ status: "approved", approved_version_id: s.exam.versionId });
  });

  it("questions, keys and the version are frozen even for the database owner", async () => {
    await expect(sql("update public.exam_items set content = '{}'::jsonb where exam_version_id = $1", [s.exam.versionId])).rejects.toThrow(/append-only/);
    await expect(sql("delete from public.exam_items where exam_version_id = $1", [s.exam.versionId])).rejects.toThrow(/append-only/);
    await expect(sql("update public.exam_item_keys set correct_option_id = null where exam_item_id in (select id from public.exam_items where exam_version_id = $1)", [s.exam.versionId])).rejects.toThrow(/append-only/);
    await expect(sql("delete from public.exam_versions where id = $1", [s.exam.versionId])).rejects.toThrow(/EXAM_VERSION_IMMUTABLE/);
    await expect(sql("update public.exam_versions set status = 'withdrawn' where id = $1", [s.exam.versionId])).rejects.toThrow(/EXAM_VERSION_IN_USE/);
    await expect(sql("update public.exams set approved_version_id = null, status = 'draft' where id = $1", [s.exam.id])).rejects.toThrow(/EXAM_HAS_ATTEMPTS/);
    await expect(sql("delete from public.exams where id = $1", [s.exam.id])).rejects.toThrow();
  });

  it("editing the bank question afterwards does not change what the student sees or how it is graded", async () => {
    const before = await paper(s);
    const edit = await owner.rpc("save_question", {
      p_id: s.exam.questionIds[0],
      p_question: { subject_id: subjectId, type: "mcq", stem: "แก้ในคลังหลังเริ่มสอบ", points: 50, options: [{ body: "ก", is_correct: true }, { body: "ข", is_correct: false }] },
    });
    expect(edit.error).toBeNull();
    expect(await paper(s)).toMatchObject({ items: before.items });
    expect(JSON.stringify((await paper(s)).items)).not.toContain("แก้ในคลังหลังเริ่มสอบ");
  });

  it("the owner can close the exam: open attempts are submitted with their saved answers, new starts are refused", async () => {
    const t = await scene();
    const [m1] = await key(t);
    await sync(t, [{ item_id: m1.id, option_id: m1.correct_option_id, seq: 1 }]);
    expect((await refused(outsider, "close_exam", { p_exam_id: t.exam.id })).code).toBe("P0002");
    expect((await refused(t.student, "close_exam", { p_exam_id: t.exam.id })).code).toBe("42501");
    expect(await rpc(owner, "close_exam", { p_exam_id: t.exam.id })).toBe(1);
    expect(await row(t)).toMatchObject({ status: "submitted", submit_reason: "exam_closed" });
    expect(await answers(t)).toHaveLength(1);

    const late = await createTestUser("student");
    await sql("insert into public.classroom_students values ($1, $2)", [t.classroomId, late.id]);
    expect((await refused(await signIn(late), "start_attempt", { p_exam_id: t.exam.id })).message).toBe("EXAM_NOT_OPEN");
  });

  it("emergency cancellation is for the Academic Admin only, needs a reason, keeps every answer, and is audit-logged", async () => {
    const t = await scene();
    const [m1] = await key(t);
    await sync(t, [{ item_id: m1.id, option_id: m1.options[0].id, seq: 1 }]);
    expect((await refused(owner, "cancel_exam", { p_exam_id: t.exam.id, p_reason: "ไฟดับทั้งโรงเรียน" })).code).toBe("42501");
    expect((await refused(admin, "cancel_exam", { p_exam_id: t.exam.id, p_reason: "" })).message).toBe("REASON_REQUIRED");
    expect(await rpc(admin, "cancel_exam", { p_exam_id: t.exam.id, p_reason: "ไฟดับทั้งโรงเรียน" })).toBe(1);

    expect((await row(t)).status).toBe("cancelled");
    expect(await answers(t)).toHaveLength(1);
    expect(await sync(t, [{ item_id: m1.id, option_id: m1.options[1].id, seq: 2 }])).toMatchObject({ ok: false, reason: "ATTEMPT_CANCELLED" });
    const [audit] = await sql<{ detail: Record<string, unknown> }>("select detail from public.audit_logs where action = 'exam.cancel' and entity_id = $1", [t.exam.id]);
    expect(audit.detail).toMatchObject({ reason: "ไฟดับทั้งโรงเรียน", attempts_cancelled: 1 });
    expect((await sql<{ n: number }>("select count(*)::int as n from public.exam_items where exam_version_id = $1", [t.exam.versionId]))[0].n).toBe(3);
  });
});

describe("15. access without permission", () => {
  let s: Scene;
  const TABLES = ["attempts", "attempt_answers", "attempt_events", "unlock_codes"];
  beforeAll(async () => {
    s = await scene();
    const [m1] = await key(s);
    await sync(s, [{ item_id: m1.id, option_id: m1.options[0].id, seq: 1 }]);
    await violate(s);
    await issue(s);
  });

  it("students and anonymous callers read nothing from the runtime tables, not even their own rows", async () => {
    const other = await signIn(await createTestUser("student"));
    for (const client of [s.student, other, anonClient()]) {
      for (const table of TABLES) {
        const { data } = await client.from(table).select("*").limit(5);
        expect(data ?? [], table).toEqual([]);
      }
    }
  });

  it("no API role holds a write privilege on them, and events cannot be altered by anyone", async () => {
    const granted = await sql(
      `select t.name, r.role, p.priv from unnest($1::text[]) t(name), unnest(array['anon','authenticated']) r(role),
              unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p(priv)
        where has_table_privilege(r.role, 'public.' || t.name, p.priv)`, [TABLES]);
    expect(granted).toEqual([]);
    expect(await sql("select relname from pg_class where relnamespace = 'public'::regnamespace and relname = any($1) and not relrowsecurity", [TABLES])).toEqual([]);
    await expect(sql("update public.attempt_events set type = 'x' where attempt_id = $1", [s.attemptId])).rejects.toThrow(/append-only/);
    await expect(sql("delete from public.attempt_events where attempt_id = $1", [s.attemptId])).rejects.toThrow(/append-only/);
    await expect(sql("truncate public.attempt_events")).rejects.toThrow(/append-only/);
  });

  it("staff of the exam can read attempts and events; other teachers cannot; nobody reads unlock codes", async () => {
    expect((await owner.from("attempts").select("id").eq("id", s.attemptId)).data).toHaveLength(1);
    expect(((await owner.from("attempt_events").select("type").eq("attempt_id", s.attemptId)).data ?? []).length).toBeGreaterThan(2);
    expect((await admin.from("attempts").select("id").eq("id", s.attemptId)).data).toHaveLength(1);
    for (const table of ["attempts", "attempt_answers", "attempt_events"]) {
      expect((await outsider.from(table).select("*").limit(5)).data ?? [], table).toEqual([]);
    }
    expect((await refused(outsider, "exam_monitor", { p_exam_id: s.exam.id })).code).toBe("P0002");
    expect((await refused(s.student, "exam_monitor", { p_exam_id: s.exam.id })).code).toBe("P0002");
  });

  it("staff cannot use the student functions, and students cannot use the staff ones", async () => {
    for (const client of [owner, admin]) {
      expect((await refused(client, "start_attempt", { p_exam_id: s.exam.id })).code).toBe("42501");
      expect((await refused(client, "sync_attempt", { p_attempt_id: s.attemptId, p_session_id: s.session, p_answers: [] })).code).toBe("42501");
      expect((await refused(client, "get_attempt_paper", { p_attempt_id: s.attemptId, p_session_id: s.session })).code).toBe("42501");
      expect((await refused(client, "redeem_unlock_code", { p_attempt_id: s.attemptId, p_session_id: s.session, p_code: "123456" })).code).toBe("42501");
    }
    for (const [fn, args] of [
      ["set_exam_staff", { p_exam_id: s.exam.id, p_staff: [] }],
      ["issue_unlock_code", { p_attempt_id: s.attemptId }],
      ["reinstate_attempt", { p_attempt_id: s.attemptId, p_reason: "ขอสอบต่อ" }],
      ["extend_attempt", { p_attempt_id: s.attemptId, p_minutes: 30, p_reason: "ขอเวลา" }],
      ["finalize_suspended_attempt", { p_attempt_id: s.attemptId, p_reason: "ขอส่ง" }],
      ["cancel_exam", { p_exam_id: s.exam.id, p_reason: "ยกเลิก" }],
    ] as const) {
      expect((await refused(s.student, fn, args)).code, fn).toBe("42501");
    }
    expect(await row(s)).toMatchObject({ status: "locked", unlock_count: 0 });
  });

  it("the monitor shows counts and one row per assigned student, without answers or keys", async () => {
    const m = await rpc(owner, "exam_monitor", { p_exam_id: s.exam.id });
    expect(m.students).toHaveLength(1);
    expect(m.students[0]).toMatchObject({ student_id: s.user.id, status: "locked", answered: 1, violations: 1, unlocks_used: 0 });
    expect(m.exam).toMatchObject({ status: "approved", can_issue_codes: true, can_close: true, is_admin: false });
    expect(JSON.stringify(m)).not.toMatch(/correct|code_hash|selected_option/);
  });

  it("the student's schedule shows their own attempt state", async () => {
    const { data } = await s.student.rpc("student_exam_list");
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({ id: s.exam.id, attempt_id: s.attemptId, attempt_status: "locked", exam_status: "approved" });
  });
});
