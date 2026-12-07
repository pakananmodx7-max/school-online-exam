import type { Browser } from "./http";
import { unique, withPg, type TestUser } from "./supabase";

export async function createSubject(name = "วิชาทดสอบ"): Promise<string> {
  return withPg(async (db) => {
    const { rows } = await db.query("insert into public.subjects (code, name) values ($1, $2) returning id", [unique("S"), name]);
    return rows[0].id as string;
  });
}

export async function createClassroom(students: TestUser[] = []): Promise<string> {
  return withPg(async (db) => {
    const { rows } = await db.query(
      "insert into public.classrooms (name, grade_level, academic_year) values ($1, 'ม.1', 2569) returning id",
      [`ห้อง ${unique()}`],
    );
    for (const s of students) {
      await db.query("insert into public.classroom_students (classroom_id, student_id) values ($1, $2)", [rows[0].id, s.id]);
    }
    return rows[0].id as string;
  });
}

export const mcq = (stem: string, correct = 1, points = 1) => ({
  type: "mcq" as const,
  stem,
  points,
  options: ["ตัวเลือกหนึ่ง", "ตัวเลือกสอง", "ตัวเลือกสาม", "ตัวเลือกสี่"].map((body, i) => ({ body: `${body} (${stem})`, is_correct: i === correct })),
});
export const essay = (stem: string, points = 5) => ({
  type: "essay" as const,
  stem,
  points,
  model_answer: `แนวคำตอบลับของ ${stem}`,
  rubric: `เกณฑ์ลับของ ${stem}`,
});

export async function json(response: Response) {
  const body = await response.json();
  return { status: response.status, data: body.data, error: body.error };
}

export const window = (opensInMinutes = 60, lengthMinutes = 120) => ({
  opens_at: new Date(Date.now() + opensInMinutes * 60_000).toISOString(),
  closes_at: new Date(Date.now() + (opensInMinutes + lengthMinutes) * 60_000).toISOString(),
  duration_minutes: 60,
});

/** A draft exam with two MCQ and one essay question, assigned to a classroom. */
export async function draftExam(teacher: Browser, subjectId: string, classroomId: string, title = `ข้อสอบ ${unique()}`, schedule = window()) {
  const questionIds: string[] = [];
  for (const body of [mcq(`คำถาม A ${unique()}`), mcq(`คำถาม B ${unique()}`, 2, 2), essay(`คำถามอัตนัย ${unique()}`)]) {
    const created = await json(await teacher.request("/api/teacher/questions", { json: { subject_id: subjectId, ...body } }));
    if (created.status !== 201) throw new Error(`question: ${JSON.stringify(created.error)}`);
    questionIds.push(created.data.id);
  }
  const exam = await json(await teacher.request("/api/teacher/exams", { json: { subject_id: subjectId, title, ...schedule } }));
  if (exam.status !== 201) throw new Error(`exam: ${JSON.stringify(exam.error)}`);
  const id = exam.data.id as string;
  const q = await teacher.request(`/api/teacher/exams/${id}/questions`, { method: "PUT", json: { items: questionIds.map((question_id) => ({ question_id })) } });
  const c = await teacher.request(`/api/teacher/exams/${id}/classrooms`, { method: "PUT", json: { classroom_ids: [classroomId] } });
  if (q.status !== 200 || c.status !== 200) throw new Error(`exam setup: ${q.status} ${c.status}`);
  return { id, questionIds, title };
}

export async function approvedExam(teacher: Browser, admin: Browser, subjectId: string, classroomId: string, schedule = window()) {
  const exam = await draftExam(teacher, subjectId, classroomId, undefined, schedule);
  const submitted = await json(await teacher.request(`/api/teacher/exams/${exam.id}/submit`, { method: "POST" }));
  if (submitted.status !== 200) throw new Error(`submit: ${JSON.stringify(submitted.error)}`);
  const reviewed = await admin.request(`/api/admin/exams/${exam.id}/review`, { json: { decision: "approve" } });
  if (reviewed.status !== 200) throw new Error(`review: ${reviewed.status}`);
  return { ...exam, versionId: submitted.data.version_id as string };
}

/** An approved exam whose window is open right now. */
export const openExam = (teacher: Browser, admin: Browser, subjectId: string, classroomId: string) =>
  approvedExam(teacher, admin, subjectId, classroomId, window(-5, 240));
