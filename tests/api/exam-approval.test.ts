import { beforeAll, describe, expect, it } from "vitest";
import { createClassroom, createSubject, draftExam, json, mcq, window } from "../helpers/fixtures";
import { loggedIn, type Browser } from "../helpers/http";
import { createTestUser, withPg } from "../helpers/supabase";

/**
 * Approval workflow: teacher submits → Academic Admin approves or returns with
 * a reason. Each submission is a frozen version; any edit after approval needs
 * a new approval.
 */

let admin: Browser, teacher: Browser, other: Browser, student: Browser;
let subjectId: string, classroomId: string;

const get = async (b: Browser, path: string) => json(await b.request(path));
const post = async (b: Browser, path: string, body?: unknown) => json(await b.request(path, { method: "POST", json: body }));
const put = async (b: Browser, path: string, body: unknown) => json(await b.request(path, { method: "PUT", json: body }));
const patch = async (b: Browser, path: string, body: unknown) => json(await b.request(path, { method: "PATCH", json: body }));
const audits = (examId: string) =>
  withPg(async (db) => (await db.query("select action from public.audit_logs where entity_id = $1 order by id", [examId])).rows.map((r) => r.action as string));

beforeAll(async () => {
  const [a, t, o, s] = await Promise.all([
    createTestUser("academic_admin"), createTestUser("teacher"), createTestUser("teacher"), createTestUser("student"),
  ]);
  subjectId = await createSubject();
  classroomId = await createClassroom([s]);
  [admin, teacher, other, student] = await Promise.all([loggedIn(a), loggedIn(t), loggedIn(o), loggedIn(s)]);
});

describe("submitting", () => {
  it("is refused with a reason until the exam is complete", async () => {
    const exam = await post(teacher, "/api/teacher/exams", { subject_id: subjectId, title: "ยังไม่ครบ" });
    expect(exam.status).toBe(201);
    const id = exam.data.id;
    const submit = () => post(teacher, `/api/teacher/exams/${id}/submit`);

    let r = await submit();
    expect([r.status, r.error.details.reason]).toEqual([400, "EXAM_NO_QUESTIONS"]);

    const q = await post(teacher, "/api/teacher/questions", { subject_id: subjectId, ...mcq("มีคำถามแล้ว") });
    await put(teacher, `/api/teacher/exams/${id}/questions`, { items: [{ question_id: q.data.id }] });
    r = await submit();
    expect(r.error.details.reason).toBe("EXAM_NO_CLASSROOMS");

    await put(teacher, `/api/teacher/exams/${id}/classrooms`, { classroom_ids: [classroomId] });
    r = await submit();
    expect(r.error.details.reason).toBe("EXAM_SCHEDULE_MISSING");

    await patch(teacher, `/api/teacher/exams/${id}`, { subject_id: subjectId, title: "ยังไม่ครบ", ...window(-600, 60) });
    r = await submit();
    expect(r.error.details.reason).toBe("EXAM_WINDOW_PAST");

    await patch(teacher, `/api/teacher/exams/${id}`, { subject_id: subjectId, title: "ยังไม่ครบ", ...window(60, 30) });
    r = await submit();
    expect(r.error.details.reason).toBe("EXAM_DURATION_EXCEEDS_WINDOW");

    await patch(teacher, `/api/teacher/exams/${id}`, { subject_id: subjectId, title: "ครบแล้ว", ...window() });
    r = await submit();
    expect(r.status).toBe(200);
    expect(r.data.status).toBe("pending_approval");
  });

  it("is refused when a question on the paper was archived", async () => {
    const exam = await draftExam(teacher, subjectId, classroomId);
    await teacher.request(`/api/teacher/questions/${exam.questionIds[0]}`, { method: "DELETE" });
    const r = await post(teacher, `/api/teacher/exams/${exam.id}/submit`);
    expect([r.status, r.error.details.reason]).toEqual([400, "EXAM_HAS_ARCHIVED_QUESTION"]);
  });

  it("freezes a version whose student-facing content holds no answer key", async () => {
    const exam = await draftExam(teacher, subjectId, classroomId);
    const submitted = await post(teacher, `/api/teacher/exams/${exam.id}/submit`);
    const rows = await withPg(async (db) => (await db.query(
      `select i.type, i.content, i.points, k.correct_option_id, k.model_answer, k.rubric
         from public.exam_items i join public.exam_item_keys k on k.exam_item_id = i.id
        where i.exam_version_id = $1 order by i.position`, [submitted.data.version_id])).rows);
    expect(rows.map((r) => r.type)).toEqual(["mcq", "mcq", "essay"]);
    for (const row of rows) {
      expect(Object.keys(row.content).sort()).toEqual(["options", "stem"]);
      for (const option of row.content.options) expect(Object.keys(option).sort()).toEqual(["body", "id"]);
      const text = JSON.stringify(row.content);
      expect(text).not.toMatch(/is_correct|correct|model_answer|rubric|แนวคำตอบลับ|เกณฑ์ลับ/);
    }
    // The key points at an option of the frozen copy, not at the bank's option id.
    const bankOptionIds = await withPg(async (db) => (await db.query(
      "select id from public.question_options where question_id = any($1)", [exam.questionIds])).rows.map((r) => r.id));
    expect(rows[0].content.options.map((o: { id: string }) => o.id)).toContain(rows[0].correct_option_id);
    expect(bankOptionIds).not.toContain(rows[0].correct_option_id);
    expect(rows[0].content.options.findIndex((o: { id: string }) => o.id === rows[0].correct_option_id)).toBe(1);
    expect(rows[2].model_answer).toMatch(/^แนวคำตอบลับ/);
    expect(rows[2].correct_option_id).toBeNull();
  });
});

describe("while waiting for approval", () => {
  let exam: Awaited<ReturnType<typeof draftExam>>;
  beforeAll(async () => {
    exam = await draftExam(teacher, subjectId, classroomId);
    expect((await post(teacher, `/api/teacher/exams/${exam.id}/submit`)).status).toBe(200);
  });

  it("the teacher cannot edit details, questions or classrooms, or submit again", async () => {
    const calls = [
      await patch(teacher, `/api/teacher/exams/${exam.id}`, { subject_id: subjectId, title: "แก้ทีหลัง" }),
      await put(teacher, `/api/teacher/exams/${exam.id}/questions`, { items: [] }),
      await put(teacher, `/api/teacher/exams/${exam.id}/classrooms`, { classroom_ids: [] }),
      await post(teacher, `/api/teacher/exams/${exam.id}/submit`),
    ];
    for (const r of calls) expect([r.status, r.error.code, r.error.details.reason]).toEqual([409, "CONFLICT", "EXAM_NOT_EDITABLE"]);
  });

  it("the teacher cannot approve or return it; students and other teachers cannot either", async () => {
    for (const who of [teacher, other, student]) {
      for (const body of [{ decision: "approve" }, { decision: "return", note: "ไม่ผ่านเกณฑ์" }]) {
        const r = await post(who, `/api/admin/exams/${exam.id}/review`, body);
        expect([r.status, r.error.code]).toEqual([403, "FORBIDDEN"]);
      }
    }
    expect((await get(teacher, `/api/teacher/exams/${exam.id}`)).data.status).toBe("pending_approval");
  });

  it("another teacher cannot open or change it, and does not learn it exists", async () => {
    expect((await get(other, `/api/teacher/exams/${exam.id}`)).status).toBe(404);
    expect((await post(other, `/api/teacher/exams/${exam.id}/reopen`)).status).toBe(404);
    expect((await post(other, `/api/teacher/exams/${exam.id}/submit`)).status).toBe(404);
    const versionId = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data.versions[0].id;
    expect((await get(other, `/api/teacher/exams/${exam.id}/versions/${versionId}`)).status).toBe(404);
    const list = await get(other, "/api/teacher/exams");
    expect(list.data.items.map((e: { id: string }) => e.id)).not.toContain(exam.id);
  });

  it("the admin sees it in the pending queue with who sent it", async () => {
    const list = await get(admin, "/api/teacher/exams?status=pending_approval");
    const row = list.data.items.find((e: { id: string }) => e.id === exam.id);
    expect(row).toMatchObject({ status: "pending_approval", item_count: 3, version_no: 1, is_mine: false });
    expect(row.created_by_name).toMatch(/^Test teacher/);
    expect(row.submitted_at).toBeTruthy();
  });

  it("returning needs a reason", async () => {
    for (const body of [{ decision: "return" }, { decision: "return", note: " " }, { decision: "return", note: "x" }, { decision: "maybe" }]) {
      const r = await post(admin, `/api/admin/exams/${exam.id}/review`, body);
      expect([r.status, r.error.code]).toEqual([400, "VALIDATION_ERROR"]);
    }
    const direct = await withPg((db) => db.query("select status from public.exams where id = $1", [exam.id]));
    expect(direct.rows[0].status).toBe("pending_approval");
  });

  it("the admin returns it with a reason; the teacher sees the reason and can edit again", async () => {
    const r = await post(admin, `/api/admin/exams/${exam.id}/review`, { decision: "return", note: "ข้อ 2 เฉลยไม่ตรงกับโจทย์" });
    expect([r.status, r.data.status]).toEqual([200, "returned"]);

    const detail = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    expect(detail).toMatchObject({ status: "returned", can_edit: true, approved_version_id: null });
    expect(detail.versions[0]).toMatchObject({ version_no: 1, status: "returned", review_note: "ข้อ 2 เฉลยไม่ตรงกับโจทย์" });
    const listed = (await get(teacher, "/api/teacher/exams")).data.items.find((e: { id: string }) => e.id === exam.id);
    expect(listed.return_reason).toBe("ข้อ 2 เฉลยไม่ตรงกับโจทย์");

    // A returned exam cannot be reviewed again until it is resubmitted.
    const again = await post(admin, `/api/admin/exams/${exam.id}/review`, { decision: "approve" });
    expect([again.status, again.error.details.reason]).toEqual([409, "EXAM_NOT_PENDING"]);
    expect((await patch(teacher, `/api/teacher/exams/${exam.id}`, { subject_id: subjectId, title: `${exam.title} (แก้ไข)`, ...window() })).status).toBe(200);
  });

  it("resubmitting creates version 2 and keeps version 1 as it was", async () => {
    const r = await post(teacher, `/api/teacher/exams/${exam.id}/submit`);
    expect(r.status).toBe(200);
    const detail = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    expect(detail.versions.map((v: { version_no: number; status: string }) => [v.version_no, v.status])).toEqual([[2, "pending"], [1, "returned"]]);
    const v1 = (await get(teacher, `/api/teacher/exams/${exam.id}/versions/${detail.versions[1].id}`)).data;
    expect(v1.settings.title).toBe(exam.title);
    const v2 = (await get(teacher, `/api/teacher/exams/${exam.id}/versions/${detail.versions[0].id}`)).data;
    expect(v2.settings.title).toBe(`${exam.title} (แก้ไข)`);
    expect(v2.items).toHaveLength(3);
    expect(v2.items[0].options.filter((o: { is_correct: boolean }) => o.is_correct)).toHaveLength(1);
  });

  it("the admin approves; the student's schedule now shows it", async () => {
    expect((await get(student, "/api/student/exams")).data.items.map((e: { id: string }) => e.id)).not.toContain(exam.id);
    const r = await post(admin, `/api/admin/exams/${exam.id}/review`, { decision: "approve" });
    expect([r.status, r.data.status]).toEqual([200, "approved"]);

    const detail = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    expect(detail).toMatchObject({ status: "approved", can_edit: false, can_reopen: true });
    expect(detail.approved_version_id).toBe(detail.versions[0].id);

    const schedule = await get(student, "/api/student/exams");
    const row = schedule.data.items.find((e: { id: string }) => e.id === exam.id);
    expect(row).toMatchObject({ title: `${exam.title} (แก้ไข)`, item_count: 3, duration_minutes: 60 });
    expect(JSON.stringify(schedule.data)).not.toMatch(/ตัวเลือก|แนวคำตอบ|เกณฑ์|is_correct|rubric/);
  });

  it("an approved exam cannot be edited or approved twice", async () => {
    const edit = await patch(teacher, `/api/teacher/exams/${exam.id}`, { subject_id: subjectId, title: "แอบแก้" });
    expect([edit.status, edit.error.details.reason]).toEqual([409, "EXAM_NOT_EDITABLE"]);
    const adminEdit = await put(admin, `/api/teacher/exams/${exam.id}/questions`, { items: [] });
    expect([adminEdit.status, adminEdit.error.details.reason]).toEqual([409, "EXAM_NOT_EDITABLE"]);
    const twice = await post(admin, `/api/admin/exams/${exam.id}/review`, { decision: "approve" });
    expect([twice.status, twice.error.details.reason]).toEqual([409, "EXAM_NOT_PENDING"]);
  });

  it("editing a bank question after approval does not change the approved paper", async () => {
    const before = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    const versionPath = `/api/teacher/exams/${exam.id}/versions/${before.approved_version_id}`;
    const frozen = (await get(teacher, versionPath)).data;

    const edited = await patch(teacher, `/api/teacher/questions/${exam.questionIds[0]}`, {
      subject_id: subjectId, type: "mcq", stem: "โจทย์ที่ถูกแก้ในคลัง", points: 9,
      options: [{ body: "ใหม่ 1", is_correct: true }, { body: "ใหม่ 2", is_correct: false }],
    });
    expect(edited.status).toBe(200);
    expect(edited.data.revision).toBe(2);

    expect((await get(teacher, versionPath)).data).toEqual(frozen);
    expect(frozen.items[0].stem).not.toBe("โจทย์ที่ถูกแก้ในคลัง");
  });

  it("reopening withdraws the approval: the student no longer sees it and it must be approved again", async () => {
    const r = await post(teacher, `/api/teacher/exams/${exam.id}/reopen`);
    expect([r.status, r.data.status]).toEqual([200, "draft"]);

    const detail = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    expect(detail).toMatchObject({ status: "draft", can_edit: true, approved_version_id: null });
    expect(detail.versions.map((v: { version_no: number; status: string }) => [v.version_no, v.status])).toEqual([[2, "withdrawn"], [1, "returned"]]);
    expect((await get(student, "/api/student/exams")).data.items.map((e: { id: string }) => e.id)).not.toContain(exam.id);

    expect((await post(admin, `/api/admin/exams/${exam.id}/review`, { decision: "approve" })).status).toBe(409);
    expect((await post(teacher, `/api/teacher/exams/${exam.id}/submit`)).status).toBe(200);
    expect((await post(admin, `/api/admin/exams/${exam.id}/review`, { decision: "approve" })).status).toBe(200);

    const after = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    expect(after.versions.map((v: { version_no: number; status: string }) => [v.version_no, v.status])).toEqual([[3, "approved"], [2, "withdrawn"], [1, "returned"]]);
    // Version 3 was frozen after the bank edit, so it carries the edited question.
    const v3 = (await get(teacher, `/api/teacher/exams/${exam.id}/versions/${after.versions[0].id}`)).data;
    expect(v3.items[0].stem).toBe("โจทย์ที่ถูกแก้ในคลัง");
    expect(v3.items[0].options).toHaveLength(2);
  });

  it("every step is in the audit log", async () => {
    const actions = await audits(exam.id);
    for (const action of ["exam.create", "exam.set_questions", "exam.set_classrooms", "exam.submit", "exam.return", "exam.update", "exam.approve", "exam.reopen"]) {
      expect(actions).toContain(action);
    }
    expect(actions.filter((a) => a === "exam.submit")).toHaveLength(3);
    expect(actions.filter((a) => a === "exam.approve")).toHaveLength(2);
  });
});

describe("paper editing", () => {
  it("rejects duplicate, unknown and archived-free rules on questions and classrooms", async () => {
    const exam = await draftExam(teacher, subjectId, classroomId);
    const zero = "00000000-0000-0000-0000-000000000000";
    let r = await put(teacher, `/api/teacher/exams/${exam.id}/questions`, { items: [{ question_id: exam.questionIds[0] }, { question_id: exam.questionIds[0] }] });
    expect(r.error.details.reason).toBe("EXAM_ITEM_DUPLICATE");
    r = await put(teacher, `/api/teacher/exams/${exam.id}/questions`, { items: [{ question_id: zero }] });
    expect(r.error.details.reason).toBe("EXAM_ITEM_NOT_FOUND");
    r = await put(teacher, `/api/teacher/exams/${exam.id}/classrooms`, { classroom_ids: [zero] });
    expect(r.error.details.reason).toBe("CLASSROOM_NOT_FOUND");
    // Nothing changed.
    const detail = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    expect(detail.items.map((i: { question: { id: string } }) => i.question.id)).toEqual(exam.questionIds);
    expect(detail.classrooms).toHaveLength(1);
    expect(detail.total_points).toBe(8);
  });

  it("keeps order and per-exam points", async () => {
    const exam = await draftExam(teacher, subjectId, classroomId);
    const [a, b, c] = exam.questionIds;
    const r = await put(teacher, `/api/teacher/exams/${exam.id}/questions`, { items: [{ question_id: c, points: 10 }, { question_id: a }] });
    expect(r.data.count).toBe(2);
    const detail = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    expect(detail.items.map((i: { question: { id: string }; points: number }) => [i.question.id, i.points])).toEqual([[c, 10], [a, 1]]);
    expect(detail.items.map((i: { question: { id: string } }) => i.question.id)).not.toContain(b);
  });
});

describe("unlock policy", () => {
  const policy = { max_unlocks: 1, unlock_code_ttl_seconds: 120, unlock_issuers: "admin_only", require_fullscreen: false, heartbeat_gap_action: "lock", heartbeat_gap_seconds: 60 };

  it("only the Academic Admin can read or change an exam's policy", async () => {
    const exam = await draftExam(teacher, subjectId, classroomId);
    for (const who of [teacher, student]) {
      expect((await get(who, `/api/admin/exams/${exam.id}/policy`)).status).toBe(403);
      expect((await put(who, `/api/admin/exams/${exam.id}/policy`, policy)).status).toBe(403);
      expect((await put(who, "/api/admin/settings/exam-policy", policy)).status).toBe(403);
    }
    expect((await get(admin, `/api/admin/exams/${exam.id}/policy`)).data).toMatchObject({ max_unlocks: 3, unlock_issuers: "exam_staff" });
    expect((await put(admin, `/api/admin/exams/${exam.id}/policy`, policy)).status).toBe(200);
    expect((await get(admin, `/api/admin/exams/${exam.id}/policy`)).data).toEqual(policy);
    expect(await audits(exam.id)).toContain("exam.policy_update");
  });

  it("never allows more than 3 unlocks, in the API or in the database", async () => {
    const exam = await draftExam(teacher, subjectId, classroomId);
    for (const bad of [{ ...policy, max_unlocks: 4 }, { ...policy, max_unlocks: -1 }, { ...policy, unlock_code_ttl_seconds: 5 }, { ...policy, unlock_issuers: "anyone" }]) {
      expect((await put(admin, `/api/admin/exams/${exam.id}/policy`, bad)).status).toBe(400);
    }
    await expect(withPg((db) => db.query("update public.exam_policies set max_unlocks = 4 where exam_id = $1", [exam.id]))).rejects.toThrow(/check/);
  });

  it("the default policy is copied into new exams", async () => {
    const original = (await get(admin, "/api/admin/settings/exam-policy")).data;
    try {
      expect((await put(admin, "/api/admin/settings/exam-policy", policy)).status).toBe(200);
      const exam = await post(teacher, "/api/teacher/exams", { subject_id: subjectId, title: "ใช้ค่าเริ่มต้นใหม่" });
      expect((await get(admin, `/api/admin/exams/${exam.data.id}/policy`)).data).toEqual(policy);
    } finally {
      expect((await put(admin, "/api/admin/settings/exam-policy", original)).status).toBe(200);
    }
  });
});
