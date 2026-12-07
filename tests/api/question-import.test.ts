import { beforeAll, describe, expect, it } from "vitest";
import { IMAGE_MARK } from "@/lib/questions/parse";
import { buildDocx, image, p } from "../helpers/docx";
import { createClassroom, createSubject, draftExam, essay, json, mcq } from "../helpers/fixtures";
import { loggedIn, type Browser } from "../helpers/http";
import { createTestUser, unique, withPg } from "../helpers/supabase";

let teacher: Browser, other: Browser, admin: Browser;
let teacherId: string;
let subjectId: string, classroomId: string;

const post = async (b: Browser, path: string, body?: unknown) => json(await b.request(path, { method: "POST", json: body }));
const get = async (b: Browser, path: string) => json(await b.request(path));
const countMine = () =>
  withPg(async (db) => (await db.query("select count(*)::int as n from public.questions where owner_id = $1", [teacherId])).rows[0].n as number);
const upload = async (b: Browser, bytes: Uint8Array<ArrayBuffer>, name: string) => {
  const form = new FormData();
  form.append("file", new File([bytes], name));
  return json(await b.request("/api/teacher/questions/import/parse", { form }));
};

const SAMPLE = `
1. เมืองหลวงของประเทศไทยคือเมืองใด
ก. เชียงใหม่
ข. กรุงเทพมหานคร
ค. ภูเก็ต
ง. ขอนแก่น
เฉลย: ข
คะแนน: 2

2. ข้อใดเป็นจำนวนเฉพาะ
ก. 4
ข. 6
ค. 7
ง. 9

3. จงอธิบายวัฏจักรของน้ำ (5 คะแนน)
แนวคำตอบ: การระเหย การควบแน่น และการตกลงมาเป็นฝน
`;

beforeAll(async () => {
  const [t, o, a] = await Promise.all([createTestUser("teacher"), createTestUser("teacher"), createTestUser("academic_admin")]);
  teacherId = t.id;
  subjectId = await createSubject();
  classroomId = await createClassroom();
  [teacher, other, admin] = await Promise.all([loggedIn(t), loggedIn(o), loggedIn(a)]);
});

describe("preview (parse)", () => {
  it("returns questions, choices, answer keys and points, flags the incomplete one, and saves nothing", async () => {
    const before = await countMine();
    const r = await post(teacher, "/api/teacher/questions/import/parse", { text: SAMPLE });
    expect(r.status).toBe(200);
    expect(r.data.summary).toMatchObject({ found: 3, ready: 2, need_fixing: 1, unparsed_lines: 0, missing_numbers: [] });
    expect(r.data.source).toMatchObject({ kind: "text", images: 0 });

    const [q1, q2, q3] = r.data.questions;
    expect(q1).toMatchObject({ number: 1, type: "mcq", points: 2, issues: [] });
    expect(q1.options.map((o: { label: string; is_correct: boolean }) => [o.label, o.is_correct])).toEqual([["ก", false], ["ข", true], ["ค", false], ["ง", false]]);
    expect(q2.issues).toEqual([expect.objectContaining({ level: "error", code: "NO_ANSWER" })]);
    expect(q3).toMatchObject({ type: "essay", points: 5, model_answer: "การระเหย การควบแน่น และการตกลงมาเป็นฝน" });
    expect(await countMine()).toBe(before);
  });

  it("reports lines it could not place instead of dropping them", async () => {
    const r = await post(teacher, "/api/teacher/questions/import/parse", { text: "ข้อสอบกลางภาค วิชาวิทยาศาสตร์\n1. โจทย์\nก. หนึ่ง\n*ข. สอง\n\n3. โจทย์ที่สาม\nก. หนึ่ง\n*ข. สอง" });
    expect(r.data.summary).toMatchObject({ found: 2, unparsed_lines: 1, missing_numbers: [2] });
    expect(r.data.unparsed).toEqual([{ line: 1, text: "ข้อสอบกลางภาค วิชาวิทยาศาสตร์" }]);
  });

  it("reads a Word file and tells the teacher how many pictures were left out and where", async () => {
    const docx = await buildDocx(
      p("1. ข้อใดถูกต้อง") + p("ก. หนึ่ง") + p("*ข. สอง") +
      `<w:p><w:r><w:t>2. จากรูป ข้อใดถูกต้อง</w:t></w:r>${image}</w:p>` + p("ก. หนึ่ง") + p("*ข. สอง") +
      `<w:tbl><w:tr><w:tc>${p("3. ในตาราง")}</w:tc></w:tr></w:tbl>` + p("ก. หนึ่ง") + p("*ข. สอง"),
    );
    const r = await upload(teacher, docx, "ข้อสอบ.docx");
    expect(r.status).toBe(200);
    expect(r.data.source).toEqual({ kind: "docx", images: 1, equations: 0, tables: 1, unlabelled_list_items: 0 });
    expect(r.data.summary).toMatchObject({ found: 3, ready: 2, need_fixing: 1 });
    expect(r.data.questions[1].stem).toContain(IMAGE_MARK);
    expect(r.data.questions[1].issues).toEqual([expect.objectContaining({ level: "error", code: "IMAGE_NOT_IMPORTED" })]);
  });

  it("refuses files that are not .docx, with a reason", async () => {
    const text = new TextEncoder().encode("1. x") as Uint8Array<ArrayBuffer>;
    const cases: [Uint8Array<ArrayBuffer>, string, string][] = [
      [text, "old.doc", "IMPORT_DOC_NOT_SUPPORTED"],
      [text, "paper.pdf", "IMPORT_FILE_TYPE"],
      [text, "fake.docx", "IMPORT_FILE_UNREADABLE"],
      [new Uint8Array(5 * 1024 * 1024 + 1), "big.docx", "IMPORT_FILE_TOO_LARGE"],
    ];
    for (const [bytes, name, reason] of cases) {
      const r = await upload(teacher, bytes, name);
      expect([name, r.status, r.error.details.reason]).toEqual([name, 400, reason]);
    }
    const empty = json(await teacher.request("/api/teacher/questions/import/parse", { form: new FormData() }));
    expect((await empty).error.details.reason).toBe("IMPORT_FILE_REQUIRED");
  });
});

describe("commit", () => {
  const commit = (b: Browser, questions: unknown[], extra: Record<string, unknown> = {}) =>
    post(b, "/api/teacher/questions/import/commit", { subject_id: subjectId, questions, ...extra });

  it("saves checked questions with their keys, owned by the teacher", async () => {
    const tag = unique();
    const r = await commit(teacher, [mcq(`นำเข้า 1 ${tag}`, 2, 2), essay(`นำเข้า 2 ${tag}`)]);
    expect(r.status).toBe(201);
    expect(r.data).toMatchObject({ created: 2, added_to_exam: false });

    const list = await get(teacher, `/api/teacher/questions?q=${encodeURIComponent(tag)}&mine=1`);
    expect(list.data.total).toBe(2);
    const saved = list.data.items.find((q: { type: string }) => q.type === "mcq");
    expect(saved).toMatchObject({ points: 2, is_mine: true, can_edit: true });
    expect(saved.options.map((o: { is_correct: boolean }) => o.is_correct)).toEqual([false, false, true, false]);
    const savedEssay = list.data.items.find((q: { type: string }) => q.type === "essay");
    expect(savedEssay.model_answer).toMatch(/^แนวคำตอบลับ/);

    const audit = await withPg(async (db) => (await db.query(
      "select detail from public.audit_logs where action = 'question.import' and actor_id = $1 order by id desc limit 1", [teacherId])).rows[0]);
    expect(audit.detail).toMatchObject({ count: 2 });
  });

  it("is all or nothing: one bad question means none are saved", async () => {
    const before = await countMine();
    const good = mcq(`ดี ${unique()}`);
    const bad: [string, unknown][] = [
      ["no answer", { ...mcq("ไม่มีเฉลย"), options: mcq("x").options.map((o) => ({ ...o, is_correct: false })) }],
      ["two answers", { ...mcq("สองเฉลย"), options: mcq("x").options.map((o) => ({ ...o, is_correct: true })) }],
      ["one option", { ...mcq("ตัวเลือกเดียว"), options: [{ body: "a", is_correct: true }] }],
      ["empty option", { ...mcq("ตัวเลือกว่าง"), options: [{ body: " ", is_correct: true }, { body: "b", is_correct: false }] }],
      ["empty stem", { ...mcq("x"), stem: "  " }],
      ["zero points", { ...mcq("x"), points: 0 }],
      ["essay with options", { ...essay("x"), options: mcq("x").options }],
      ["image marker in stem", mcq(`ดูรูป ${IMAGE_MARK} แล้วตอบ`)],
      ["image marker in option", { ...mcq("x"), options: [{ body: IMAGE_MARK, is_correct: true }, { body: "b", is_correct: false }] }],
    ];
    for (const [label, question] of bad) {
      const r = await commit(teacher, [good, question, good]);
      expect([label, r.status, r.error?.code]).toEqual([label, 400, "VALIDATION_ERROR"]);
    }
    expect((await commit(teacher, [])).status).toBe(400);
    expect((await commit(teacher, Array.from({ length: 201 }, (_, i) => mcq(`q${i}`)))).status).toBe(400);
    expect((await post(teacher, "/api/teacher/questions/import/commit", { subject_id: "00000000-0000-0000-0000-000000000000", questions: [good] })).status).toBe(400);
    expect(await countMine()).toBe(before);
  });

  it("the database enforces the same rules when the API is bypassed", async () => {
    const before = await countMine();
    const { signIn } = await import("../helpers/supabase");
    const t = await createTestUser("teacher");
    const client = await signIn(t);
    const bad = [
      [mcq("ok"), { type: "mcq", stem: "no key", points: 1, options: [{ body: "a", is_correct: false }, { body: "b", is_correct: false }] }],
      [{ type: "mcq", stem: "x", points: 1, options: [{ body: "a", is_correct: true }] }],
      [{ type: "essay", stem: "", points: 1 }],
      [{ type: "truefalse", stem: "x", points: 1 }],
    ];
    for (const questions of bad) {
      const { data, error } = await client.rpc("import_questions", { p_subject_id: subjectId, p_questions: questions });
      expect(data).toBeNull();
      expect(error?.code).toBe("22023");
    }
    const n = await withPg(async (db) => (await db.query("select count(*)::int as n from public.questions where owner_id = $1", [t.id])).rows[0].n);
    expect(n).toBe(0);
    expect(await countMine()).toBe(before);
  });

  it("imports 200 questions in one request", async () => {
    const tag = unique();
    const r = await commit(teacher, Array.from({ length: 200 }, (_, i) => mcq(`ชุดใหญ่ ${tag} ข้อ ${i + 1}`, i % 4)));
    expect([r.status, r.data.created]).toEqual([201, 200]);
    const list = await get(teacher, `/api/teacher/questions?q=${encodeURIComponent(`ชุดใหญ่ ${tag}`)}&page_size=1`);
    expect(list.data.total).toBe(200);
  });

  it("can append the imported questions to the teacher's own draft exam, keeping what was there", async () => {
    const exam = await draftExam(teacher, subjectId, classroomId);
    const r = await commit(teacher, [mcq(`ต่อท้าย ${unique()}`)], { exam_id: exam.id });
    expect(r.data).toMatchObject({ created: 1, added_to_exam: true });
    const detail = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    expect(detail.items.map((i: { question: { id: string } }) => i.question.id)).toEqual([...exam.questionIds, r.data.question_ids[0]]);
  });

  it("does not touch another teacher's exam, and says the questions went to the bank only", async () => {
    const exam = await draftExam(teacher, subjectId, classroomId);
    const r = await commit(other, [mcq(`แอบใส่ ${unique()}`)], { exam_id: exam.id });
    expect(r.status).toBe(201);
    expect(r.data).toMatchObject({ created: 1, added_to_exam: false, exam_error: "NOT_FOUND" });
    const detail = (await get(teacher, `/api/teacher/exams/${exam.id}`)).data;
    expect(detail.items).toHaveLength(3);
  });
});

describe("question bank", () => {
  it("creates, edits and archives a question; the revision counts edits", async () => {
    const created = await post(teacher, "/api/teacher/questions", { subject_id: subjectId, ...mcq(`คลัง ${unique()}`), tags: ["บทที่ 1"], difficulty: 3 });
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ revision: 1, tags: ["บทที่ 1"], difficulty: 3, is_archived: false });
    const id = created.data.id;

    const edited = json(await teacher.request(`/api/teacher/questions/${id}`, { method: "PATCH", json: { subject_id: subjectId, ...essay("เปลี่ยนเป็นอัตนัย") } }));
    expect((await edited).data).toMatchObject({ type: "essay", revision: 2, options: [] });

    expect((await teacher.request(`/api/teacher/questions/${id}`, { method: "DELETE" })).status).toBe(200);
    expect((await get(teacher, `/api/teacher/questions/${id}`)).data.is_archived).toBe(true);
    const again = json(await teacher.request(`/api/teacher/questions/${id}`, { method: "PATCH", json: { subject_id: subjectId, ...essay("แก้หลังเก็บ") } }));
    expect((await again).status).not.toBe(200);

    // Only the owner (or an admin) can bring it back; then it is editable again.
    expect([403, 404]).toContain((await other.request(`/api/teacher/questions/${id}/restore`, { method: "POST" })).status);
    expect((await teacher.request(`/api/teacher/questions/${id}/restore`, { method: "POST" })).status).toBe(200);
    expect((await get(teacher, `/api/teacher/questions/${id}`)).data).toMatchObject({ is_archived: false, can_edit: true });
  });

  it("other teachers can read and reuse a question but not change it; an admin can", async () => {
    const created = await post(teacher, "/api/teacher/questions", { subject_id: subjectId, ...mcq(`ของครูคนแรก ${unique()}`) });
    const id = created.data.id;
    const seen = await get(other, `/api/teacher/questions/${id}`);
    expect(seen.data).toMatchObject({ is_mine: false, can_edit: false });

    const edit = json(await other.request(`/api/teacher/questions/${id}`, { method: "PATCH", json: { subject_id: subjectId, ...mcq("ยึด") } }));
    expect([403, 404]).toContain((await edit).status);
    expect([403, 404]).toContain((await other.request(`/api/teacher/questions/${id}`, { method: "DELETE" })).status);
    expect((await get(teacher, `/api/teacher/questions/${id}`)).data).toMatchObject({ revision: 1, is_archived: false });

    const byAdmin = json(await admin.request(`/api/teacher/questions/${id}`, { method: "PATCH", json: { subject_id: subjectId, ...mcq("แก้โดยฝ่ายวิชาการ") } }));
    expect((await byAdmin).data).toMatchObject({ stem: "แก้โดยฝ่ายวิชาการ", revision: 2 });
  });

  it("stores HTML as plain text, never as markup", async () => {
    const stem = `<img src=x onerror=alert(1)> <script>alert(2)</script> ${unique()}`;
    const created = await post(teacher, "/api/teacher/questions", { subject_id: subjectId, ...mcq(stem) });
    expect(created.data.stem).toBe(stem);
  });

  it("search treats % and _ as text, and filters by type and subject", async () => {
    const tag = unique();
    await post(teacher, "/api/teacher/questions", { subject_id: subjectId, ...mcq(`ลด 50% ${tag}`) });
    await post(teacher, "/api/teacher/questions", { subject_id: subjectId, ...essay(`เรียงความ ${tag}`) });
    expect((await get(teacher, `/api/teacher/questions?q=${tag}`)).data.total).toBe(2);
    expect((await get(teacher, `/api/teacher/questions?q=${tag}&type=essay`)).data.total).toBe(1);
    expect((await get(teacher, `/api/teacher/questions?q=${tag}&subject_id=${await createSubject()}`)).data.total).toBe(0);
    expect((await get(teacher, "/api/teacher/questions?q=%25%25%25")).data.total).toBeGreaterThan(2);
    expect((await get(teacher, "/api/teacher/questions?page_size=1000")).status).toBe(400);
  });

  it("lookups list active subjects and classrooms with student counts", async () => {
    const r = await get(teacher, "/api/teacher/lookups");
    expect(r.data.subjects.map((s: { id: string }) => s.id)).toContain(subjectId);
    expect(r.data.classrooms.find((c: { id: string }) => c.id === classroomId)).toMatchObject({ student_count: 0 });
  });
});
