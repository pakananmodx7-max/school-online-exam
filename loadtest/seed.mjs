// Prepares a STAGING system for a load test. Fake accounts only.
//
//   node loadtest/seed.mjs accounts   create the admin, teacher, classrooms and students (repeatable)
//   node loadtest/seed.mjs exam       create and approve a fresh multiple-choice exam, open now
//   node loadtest/seed.mjs finish     close the current exam and release its results
//
// Environment: APP_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, LOADTEST_CONFIRM_HOST
// Optional:    LOADTEST_STUDENTS (600), LOADTEST_QUESTIONS (40), LOADTEST_CLASS_SIZE (40),
//              LOADTEST_ADMIN_EMAIL + LOADTEST_ADMIN_PASSWORD when an Academic Admin already exists.
//
// Everything goes through the app's own API, the way staff would do it; the
// service key is only used to give the fake accounts a known password.
import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { Session, guardTarget, loadState, need, pool, saveState, studentCode } from "./lib.mjs";

const command = process.argv[2];
const appUrl = need("APP_URL").replace(/\/$/, "");
guardTarget(appUrl);

const STUDENTS = Number(process.env.LOADTEST_STUDENTS || 600);
const QUESTIONS = Number(process.env.LOADTEST_QUESTIONS || 40);
const CLASS_SIZE = Number(process.env.LOADTEST_CLASS_SIZE || 40);
const YEAR = 2569;

function service() {
  return createClient(need("SUPABASE_URL"), need("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function setPassword(svc, userId, password) {
  const { error } = await svc.auth.admin.updateUserById(userId, { password });
  if (error) throw new Error(`set password: ${error.message}`);
  const { error: flagError } = await svc.rpc("svc_password_changed", { p_user_id: userId });
  if (flagError) throw new Error(`clear must-change flag: ${flagError.message}`);
}

async function accounts() {
  const svc = service();
  const password = `Lt-${randomBytes(12).toString("base64url")}`;
  let adminEmail = process.env.LOADTEST_ADMIN_EMAIL;
  let adminPassword = process.env.LOADTEST_ADMIN_PASSWORD;

  if (!adminEmail) {
    adminEmail = "loadtest-admin@loadtest.invalid";
    adminPassword = password;
    const { data, error } = await svc.auth.admin.createUser({ email: adminEmail, password, email_confirm: true });
    if (error) throw new Error(`create admin: ${error.message} (if an admin exists, pass LOADTEST_ADMIN_EMAIL and LOADTEST_ADMIN_PASSWORD)`);
    const { error: profileError } = await svc.rpc("svc_bootstrap_admin", {
      p_user_id: data.user.id, p_email: adminEmail, p_full_name: "ผู้ดูแล ทดสอบโหลด",
    });
    if (profileError) {
      await svc.auth.admin.deleteUser(data.user.id);
      throw new Error(`bootstrap admin: ${profileError.message} (pass LOADTEST_ADMIN_EMAIL and LOADTEST_ADMIN_PASSWORD instead)`);
    }
    await svc.rpc("svc_password_changed", { p_user_id: data.user.id });
    console.log("admin created");
  }

  const admin = await new Session(appUrl).login(adminEmail, adminPassword);

  const tag = Date.now().toString(36);
  const teacherEmail = `loadtest-teacher-${tag}@loadtest.invalid`;
  const teacher = await admin.must("/api/admin/users", { json: { role: "teacher", full_name: "ครู ทดสอบโหลด", email: teacherEmail } });
  await setPassword(svc, teacher.id, password);
  const subject = await admin.must("/api/admin/subjects", { json: { code: `LT${tag}`.slice(0, 20), name: "วิชาทดสอบโหลด" } });
  console.log("teacher and subject created");

  // Students through the roster import, 50 rows a batch like the screen does.
  const rows = Array.from({ length: STUDENTS }, (_, i) => ({
    student_code: studentCode(i + 1),
    full_name: `นักเรียนทดสอบ ${String(i + 1).padStart(4, "0")}`,
    classroom: `LT ห้อง ${Math.floor(i / CLASS_SIZE) + 1}`,
    grade_level: "ม.1",
    seat_no: (i % CLASS_SIZE) + 1,
  }));
  for (let at = 0; at < rows.length; at += 50) {
    const batch = await admin.must("/api/admin/users/import/commit", { json: { academic_year: YEAR, rows: rows.slice(at, at + 50) } });
    for (const r of batch.results) {
      if (r.status === "error") throw new Error(`student ${r.student_code}: ${r.message}`);
    }
    process.stdout.write(`\rstudents imported: ${Math.min(at + 50, rows.length)}/${rows.length}`);
  }
  console.log();

  const classrooms = (await admin.must("/api/admin/classrooms")).items.filter((c) => c.name.startsWith("LT ห้อง ") && c.academic_year === YEAR);
  const classroomIds = classrooms.map((c) => c.id);
  const ids = [];
  for (const id of classroomIds) {
    const list = await admin.must(`/api/admin/classrooms/${id}/students`);
    for (const s of list.items) if (/^lt\d{5}$/.test(s.student_code)) ids.push(s.id);
  }
  if (ids.length < STUDENTS) throw new Error(`only ${ids.length} of ${STUDENTS} students found in the load-test classrooms`);

  let done = 0;
  await pool(ids, 8, async (id) => {
    await setPassword(svc, id, password);
    if (++done % 50 === 0) process.stdout.write(`\rpasswords set: ${done}/${ids.length}`);
  });
  console.log(`\rpasswords set: ${ids.length}/${ids.length}`);

  saveState({ appUrl, password, adminEmail, adminPassword, teacherEmail, subjectId: subject.id, classroomIds, students: STUDENTS, exam: null });
  console.log(`done: ${STUDENTS} students in ${classroomIds.length} classrooms. State in loadtest/.data/state.json (not committed).`);
}

async function exam() {
  const state = loadState();
  if (state.appUrl !== appUrl) throw new Error(`state.json belongs to ${state.appUrl}, not ${appUrl}`);
  const teacher = await new Session(appUrl).login(state.teacherEmail, state.password);
  const admin = await new Session(appUrl).login(state.adminEmail, state.adminPassword);
  const tag = Date.now().toString(36);

  const created = await teacher.must("/api/teacher/exams", {
    json: {
      subject_id: state.subjectId,
      title: `ข้อสอบทดสอบโหลด ${tag}`,
      opens_at: new Date(Date.now() - 60_000).toISOString(),
      closes_at: new Date(Date.now() + 4 * 3600_000).toISOString(),
      duration_minutes: 60,
      result_visibility: "per_item",
    },
  });
  const questions = Array.from({ length: QUESTIONS }, (_, q) => ({
    type: "mcq",
    stem: `(${tag}) ข้อ ${q + 1}: ข้อความคำถามสำหรับทดสอบโหลด ความยาวใกล้เคียงข้อสอบจริง เพื่อให้ขนาดข้อมูลที่ส่งไปยังเครื่องนักเรียนสมจริง`,
    points: 1,
    options: Array.from({ length: 4 }, (_, o) => ({ body: `ตัวเลือกที่ ${o + 1} ของข้อ ${q + 1}`, is_correct: o === q % 4 })),
  }));
  const imported = await teacher.must("/api/teacher/questions/import/commit", { json: { subject_id: state.subjectId, exam_id: created.id, questions } });
  if (!imported.added_to_exam) throw new Error(`questions were not added to the exam: ${imported.exam_error}`);
  await teacher.must(`/api/teacher/exams/${created.id}/classrooms`, { method: "PUT", json: { classroom_ids: state.classroomIds } });
  await teacher.must(`/api/teacher/exams/${created.id}/submit`, { method: "POST" });
  await admin.must(`/api/admin/exams/${created.id}/review`, { json: { decision: "approve" } });

  state.exam = { id: created.id, questions: QUESTIONS, createdAt: new Date().toISOString() };
  saveState(state);
  console.log(`exam ${created.id} approved and open (${QUESTIONS} questions)`);
}

async function finish() {
  const state = loadState();
  if (!state.exam) throw new Error("no current exam");
  const teacher = await new Session(appUrl).login(state.teacherEmail, state.password);
  const closed = await teacher.must(`/api/teacher/exams/${state.exam.id}/close`, { method: "POST" });
  await teacher.must(`/api/teacher/exams/${state.exam.id}/results`, { json: { action: "release", visibility: "per_item" } });
  console.log(`exam closed (${closed.attempts_submitted} open attempts submitted by the server), results released`);
}

const commands = { accounts, exam, finish };
if (!commands[command]) {
  console.error("usage: node loadtest/seed.mjs accounts|exam|finish");
  process.exit(2);
}
commands[command]().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
