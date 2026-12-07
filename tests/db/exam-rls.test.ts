import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { approvedExam, createClassroom, createSubject, mcq } from "../helpers/fixtures";
import { loggedIn } from "../helpers/http";
import { anonClient, createTestUser, signIn, withPg } from "../helpers/supabase";

/**
 * Security test 1: with a student's JWT, straight against the Data API (no app
 * in between), nothing about questions, papers or answer keys can be read or
 * changed. Also checks that staff see only what they should.
 */

let student: SupabaseClient;
let outsider: SupabaseClient; // a teacher who neither owns nor staffs the exam
let owner: SupabaseClient;
let exam: Awaited<ReturnType<typeof approvedExam>>;
let subjectId: string;

const TABLES = [
  "questions", "question_options", "question_keys",
  "exams", "exam_policies", "exam_staff", "exam_classrooms", "exam_questions",
  "exam_versions", "exam_items", "exam_item_keys", "system_settings",
];

beforeAll(async () => {
  const [admin, teacher, other, pupil] = await Promise.all([
    createTestUser("academic_admin"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("student"),
  ]);
  subjectId = await createSubject();
  const classroomId = await createClassroom([pupil]);
  exam = await approvedExam(await loggedIn(teacher), await loggedIn(admin), subjectId, classroomId);
  [student, outsider, owner] = await Promise.all([signIn(pupil), signIn(other), signIn(teacher)]);
});

describe("student with a real JWT against the Data API", () => {
  it("the data exists (so an empty answer below means something)", async () => {
    const counts = await withPg(async (db) => (await db.query(
      "select (select count(*) from public.exam_item_keys k join public.exam_items i on i.id = k.exam_item_id where i.exam_version_id = $1)::int as keys, (select count(*) from public.question_keys)::int as bank_keys",
      [exam.versionId],
    )).rows[0]);
    expect(counts.keys).toBe(3);
    expect(counts.bank_keys).toBeGreaterThanOrEqual(3);
  });

  it.each(TABLES)("cannot read %s", async (table) => {
    const { data, error } = await student.from(table).select("*").limit(5);
    expect(error !== null || (data ?? []).length === 0).toBe(true);
    expect(data ?? []).toEqual([]);
  });

  it.each(TABLES)("cannot write %s", async (table) => {
    const insert = await student.from(table).insert({ id: crypto.randomUUID() }).select();
    expect(["42501", "PGRST204"]).toContain(insert.error?.code);
    const update = await student.from(table).update({ updated_at: new Date().toISOString() }).neq("created_at", "1970-01-01").select();
    expect(update.error !== null || (update.data ?? []).length === 0).toBe(true);
    const remove = await student.from(table).delete().neq("created_at", "1970-01-01").select();
    expect(remove.error !== null || (remove.data ?? []).length === 0).toBe(true);
  });

  it("no API role holds a write privilege on any of these tables", async () => {
    const { rows } = await withPg((db) => db.query(
      `select t.name, r.role, p.priv
         from unnest($1::text[]) t(name), unnest(array['anon','authenticated']) r(role),
              unnest(array['INSERT','UPDATE','DELETE','TRUNCATE']) p(priv)
        where has_table_privilege(r.role, 'public.' || t.name, p.priv)`,
      [TABLES],
    ));
    expect(rows).toEqual([]);
    const rls = await withPg((db) => db.query(
      "select relname from pg_class where relnamespace = 'public'::regnamespace and relname = any($1) and not relrowsecurity", [TABLES],
    ));
    expect(rls.rows).toEqual([]);
  });

  it("cannot call any staff function", async () => {
    const calls: [string, Record<string, unknown>][] = [
      ["save_question", { p_id: null, p_question: { subject_id: subjectId, ...mcq("x") } }],
      ["import_questions", { p_subject_id: subjectId, p_questions: [mcq("x")] }],
      ["archive_question", { p_id: exam.questionIds[0], p_archived: true }],
      ["save_exam", { p_id: null, p_exam: { subject_id: subjectId, title: "x" } }],
      ["set_exam_questions", { p_exam_id: exam.id, p_items: [] }],
      ["set_exam_classrooms", { p_exam_id: exam.id, p_classroom_ids: [] }],
      ["submit_exam", { p_exam_id: exam.id }],
      ["review_exam", { p_exam_id: exam.id, p_decision: "approve", p_note: null }],
      ["reopen_exam", { p_exam_id: exam.id }],
      ["archive_exam", { p_exam_id: exam.id }],
      ["set_exam_policy", { p_exam_id: exam.id, p_policy: { max_unlocks: 3 } }],
      ["set_default_exam_policy", { p_policy: { max_unlocks: 3 } }],
    ];
    for (const [fn, args] of calls) {
      const { data, error } = await student.rpc(fn, args);
      expect(error, fn).not.toBeNull();
      expect(data, fn).toBeNull();
    }
    const state = await withPg(async (db) => (await db.query("select status from public.exams where id = $1", [exam.id])).rows[0]);
    expect(state.status).toBe("approved");
  });

  it("sees only the schedule of the approved exam, with no paper content", async () => {
    const { data, error } = await student.rpc("student_exam_list");
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect(Object.keys(data[0]).sort()).toEqual(
      ["attempt_id", "attempt_status", "closes_at", "duration_minutes", "exam_status", "id", "item_count", "opens_at", "result_available", "server_now", "subject_name", "title"],
    );
    expect(JSON.stringify(data)).not.toMatch(/ตัวเลือก|แนวคำตอบ|เกณฑ์|correct|rubric|model_answer/);
  });

  it("an anonymous caller can read and call nothing", async () => {
    const anon = anonClient();
    for (const table of TABLES) {
      const { data } = await anon.from(table).select("*").limit(1);
      expect(data ?? [], table).toEqual([]);
    }
    expect((await anon.rpc("student_exam_list")).error).not.toBeNull();
  });
});

describe("staff against the Data API", () => {
  it("a teacher cannot write tables directly, only through the checked functions", async () => {
    for (const table of TABLES) {
      const insert = await owner.from(table).insert({ id: crypto.randomUUID() }).select();
      expect(["42501", "PGRST204"], table).toContain(insert.error?.code);
    }
    const update = await owner.from("exams").update({ status: "approved" }).eq("id", exam.id).select();
    expect(update.error !== null || (update.data ?? []).length === 0).toBe(true);
    const key = await owner.from("exam_item_keys").update({ model_answer: "x" }).neq("exam_item_id", crypto.randomUUID()).select();
    expect(key.error !== null || (key.data ?? []).length === 0).toBe(true);
  });

  it("the owner reads their exam, its frozen items and keys", async () => {
    expect((await owner.from("exams").select("id").eq("id", exam.id)).data).toHaveLength(1);
    const items = await owner.from("exam_items").select("id, exam_item_keys(exam_item_id)").eq("exam_version_id", exam.versionId);
    expect(items.data).toHaveLength(3);
  });

  it("another teacher cannot see the exam, its versions, items or keys", async () => {
    expect((await outsider.from("exams").select("id").eq("id", exam.id)).data).toEqual([]);
    expect((await outsider.from("exam_versions").select("id").eq("exam_id", exam.id)).data).toEqual([]);
    expect((await outsider.from("exam_items").select("id").eq("exam_version_id", exam.versionId)).data).toEqual([]);
    expect((await outsider.from("exam_item_keys").select("exam_item_id").limit(50)).data).toEqual([]);
    expect((await outsider.from("exam_questions").select("exam_id").eq("exam_id", exam.id)).data).toEqual([]);
  });

  it("another teacher cannot edit, submit, reopen or archive it", async () => {
    for (const [fn, args] of [
      ["save_exam", { p_id: exam.id, p_exam: { subject_id: subjectId, title: "hijack" } }],
      ["set_exam_questions", { p_exam_id: exam.id, p_items: [] }],
      ["set_exam_classrooms", { p_exam_id: exam.id, p_classroom_ids: [] }],
      ["submit_exam", { p_exam_id: exam.id }],
      ["reopen_exam", { p_exam_id: exam.id }],
      ["archive_exam", { p_exam_id: exam.id }],
    ] as const) {
      expect((await outsider.rpc(fn, args)).error, fn).not.toBeNull();
    }
    const row = await withPg(async (db) => (await db.query("select status, title from public.exams where id = $1", [exam.id])).rows[0]);
    expect(row).toEqual({ status: "approved", title: exam.title });
  });

  it("a teacher cannot approve, return, or change unlock policy", async () => {
    for (const client of [owner, outsider]) {
      expect((await client.rpc("review_exam", { p_exam_id: exam.id, p_decision: "return", p_note: "ไม่ผ่าน" })).error).not.toBeNull();
      expect((await client.rpc("set_exam_policy", { p_exam_id: exam.id, p_policy: { max_unlocks: 0, unlock_code_ttl_seconds: 300, unlock_issuers: "exam_staff", require_fullscreen: false, heartbeat_gap_action: "flag", heartbeat_gap_seconds: 90 } })).error).not.toBeNull();
      expect((await client.rpc("set_default_exam_policy", { p_policy: { max_unlocks: 0, unlock_code_ttl_seconds: 300, unlock_issuers: "exam_staff", require_fullscreen: false, heartbeat_gap_action: "flag", heartbeat_gap_seconds: 90 } })).error).not.toBeNull();
    }
    const policy = await withPg(async (db) => (await db.query("select max_unlocks, require_fullscreen from public.exam_policies where exam_id = $1", [exam.id])).rows[0]);
    expect(policy).toEqual({ max_unlocks: 3, require_fullscreen: true });
  });
});
