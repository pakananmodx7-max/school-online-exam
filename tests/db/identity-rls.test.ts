import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { anonClient, createTestUser, service, signIn, unique, withPg, type TestUser } from "../helpers/supabase";

/**
 * These tests talk to the Supabase Data API exactly as an attacker holding a
 * valid student / teacher token could: without going through the app server.
 */

let admin: TestUser, teacher: TestUser, otherTeacher: TestUser, student: TestUser, otherStudent: TestUser;
let asAdmin: SupabaseClient, asTeacher: SupabaseClient, asStudent: SupabaseClient;
let classroomId: string, otherClassroomId: string;

beforeAll(async () => {
  [admin, teacher, otherTeacher, student, otherStudent] = await Promise.all([
    createTestUser("academic_admin"),
    createTestUser("teacher"),
    createTestUser("teacher"),
    createTestUser("student"),
    createTestUser("student"),
  ]);
  [asAdmin, asTeacher, asStudent] = await Promise.all([signIn(admin), signIn(teacher), signIn(student)]);

  await withPg(async (db) => {
    const a = await db.query(
      `insert into public.classrooms (name, grade_level, academic_year) values ($1, 'M4', 2569) returning id`,
      [unique("R")],
    );
    const b = await db.query(
      `insert into public.classrooms (name, grade_level, academic_year) values ($1, 'M4', 2569) returning id`,
      [unique("R")],
    );
    classroomId = a.rows[0].id;
    otherClassroomId = b.rows[0].id;
    await db.query(`insert into public.classroom_students values ($1, $2), ($3, $4)`, [
      classroomId,
      student.id,
      otherClassroomId,
      otherStudent.id,
    ]);
  });
});

describe("access token", () => {
  it("carries the role claim from profiles", async () => {
    const { data } = await asStudent.auth.getSession();
    const payload = JSON.parse(Buffer.from(data.session!.access_token.split(".")[1], "base64url").toString());
    expect(payload.user_role).toBe("student");
    expect(payload.must_change_password).toBe(false);
  });

  it("is not issued to an auth user without a profile", async () => {
    const orphan = await createTestUser("teacher", { withProfile: false });
    const { data, error } = await anonClient().auth.signInWithPassword({ email: orphan.email, password: orphan.password });
    expect(error).not.toBeNull();
    expect(data.session).toBeNull();
  });

  it("public sign-up is disabled", async () => {
    const { data, error } = await anonClient().auth.signUp({ email: `${unique()}@test.invalid`, password: "Password-123456" });
    expect(error).not.toBeNull();
    expect(data.session).toBeNull();
  });
});

describe("anonymous caller", () => {
  it.each(["profiles", "classrooms", "classroom_students", "subjects", "audit_logs"])("cannot read %s", async (table) => {
    const { data, error } = await anonClient().from(table).select("*").limit(1);
    expect(error).not.toBeNull();
    expect(data).toBeNull();
  });

  it("cannot call current_profile", async () => {
    const { error } = await anonClient().rpc("current_profile");
    expect(error).not.toBeNull();
  });
});

describe("student", () => {
  it("reads only their own profile", async () => {
    const { data, error } = await asStudent.from("profiles").select("id");
    expect(error).toBeNull();
    expect(data).toEqual([{ id: student.id }]);
  });

  it("reads only their own classroom and membership", async () => {
    const classrooms = await asStudent.from("classrooms").select("id");
    expect(classrooms.data).toEqual([{ id: classroomId }]);
    const members = await asStudent.from("classroom_students").select("student_id");
    expect(members.data).toEqual([{ student_id: student.id }]);
  });

  it("cannot escalate their own role or reactivate themselves", async () => {
    const { data } = await asStudent.from("profiles").update({ role: "academic_admin" }).eq("id", student.id).select();
    expect(data ?? []).toEqual([]);
    const check = await withPg((db) => db.query(`select role from public.profiles where id = $1`, [student.id]));
    expect(check.rows[0].role).toBe("student");
  });

  it("cannot change their own name or password flag", async () => {
    const { data } = await asStudent
      .from("profiles")
      .update({ full_name: "Hacked", must_change_password: false })
      .eq("id", student.id)
      .select();
    expect(data ?? []).toEqual([]);
  });

  it("cannot insert a profile, classroom, membership or subject", async () => {
    const profile = await asStudent
      .from("profiles")
      .insert({ id: student.id, role: "academic_admin", full_name: "x", email: "x@test.invalid" });
    expect(profile.error).not.toBeNull();
    const classroom = await asStudent.from("classrooms").insert({ name: unique(), grade_level: "M1", academic_year: 2569 });
    expect(classroom.error).not.toBeNull();
    const member = await asStudent.from("classroom_students").insert({ classroom_id: otherClassroomId, student_id: student.id });
    expect(member.error).not.toBeNull();
    const subject = await asStudent.from("subjects").insert({ code: unique("S"), name: "x" });
    expect(subject.error).not.toBeNull();
  });

  it("cannot delete profiles or memberships", async () => {
    const profile = await asStudent.from("profiles").delete().eq("id", otherStudent.id);
    expect(profile.error).not.toBeNull(); // no DELETE grant at all
    await asStudent.from("classroom_students").delete().eq("student_id", otherStudent.id);
    const check = await withPg((db) =>
      db.query(`select 1 from public.classroom_students where student_id = $1`, [otherStudent.id]),
    );
    expect(check.rowCount).toBe(1);
  });

  it("cannot read the audit log", async () => {
    const { data } = await asStudent.from("audit_logs").select("id").limit(5);
    expect(data ?? []).toEqual([]);
  });

  it.each([
    ["svc_login_begin", { p_identifier: "x" }],
    ["svc_login_finish", { p_attempt_id: 1, p_success: true }],
    ["svc_password_changed", { p_user_id: "00000000-0000-0000-0000-000000000000" }],
    ["svc_bootstrap_admin", { p_user_id: "00000000-0000-0000-0000-000000000000", p_email: "a@b.c", p_full_name: "x" }],
    ["custom_access_token_hook", { event: {} }],
  ])("cannot execute %s", async (fn, args) => {
    const { error } = await asStudent.rpc(fn, args);
    expect(error).not.toBeNull();
  });

  it("cannot use the admin password-reset function", async () => {
    const { error } = await asStudent.rpc("admin_password_was_reset", { p_user_id: otherStudent.id });
    expect(error?.code).toBe("42501");
  });
});

describe("teacher", () => {
  it("reads student profiles and own profile, but no other staff", async () => {
    const { data } = await asTeacher.from("profiles").select("id, role");
    const ids = (data || []).map((r) => r.id);
    expect(ids).toContain(teacher.id);
    expect(ids).toContain(student.id);
    expect(ids).not.toContain(admin.id);
    expect(ids).not.toContain(otherTeacher.id);
  });

  it("cannot write profiles, classrooms, memberships or subjects", async () => {
    const promote = await asTeacher.from("profiles").update({ role: "academic_admin" }).eq("id", teacher.id).select();
    expect(promote.data ?? []).toEqual([]);
    const rename = await asTeacher.from("profiles").update({ full_name: "x" }).eq("id", student.id).select();
    expect(rename.data ?? []).toEqual([]);
    expect((await asTeacher.from("classrooms").insert({ name: unique(), grade_level: "M1", academic_year: 2569 })).error).not.toBeNull();
    expect((await asTeacher.from("subjects").insert({ code: unique("S"), name: "x" })).error).not.toBeNull();
    const move = await asTeacher.from("classroom_students").delete().eq("student_id", student.id).select();
    expect(move.data ?? []).toEqual([]);
  });

  it("cannot read the audit log or reset passwords", async () => {
    expect((await asTeacher.from("audit_logs").select("id").limit(5)).data ?? []).toEqual([]);
    const { error } = await asTeacher.rpc("admin_password_was_reset", { p_user_id: student.id });
    expect(error?.code).toBe("42501");
  });
});

describe("academic admin", () => {
  it("reads every profile and the audit log", async () => {
    const { data } = await asAdmin.from("profiles").select("id").in("id", [admin.id, teacher.id, student.id]);
    expect(data).toHaveLength(3);
    const audit = await asAdmin.from("audit_logs").select("id").limit(1);
    expect(audit.error).toBeNull();
    expect(audit.data).toHaveLength(1);
  });

  it("writes are recorded in the audit log with the actor", async () => {
    const code = unique("S");
    const { data, error } = await asAdmin.from("subjects").insert({ code, name: "Audit test" }).select("id").single();
    expect(error).toBeNull();
    const audit = await asAdmin
      .from("audit_logs")
      .select("actor_id, actor_role, action")
      .eq("entity_type", "subjects")
      .eq("entity_id", data!.id);
    expect(audit.data).toEqual([{ actor_id: admin.id, actor_role: "academic_admin", action: "subjects.insert" }]);
  });

  it("cannot turn a student into staff", async () => {
    const { error } = await asAdmin.from("profiles").update({ role: "teacher", student_code: null }).eq("id", otherStudent.id);
    expect(error).not.toBeNull();
  });

  it("cannot put a teacher in a classroom", async () => {
    const { error } = await asAdmin.from("classroom_students").insert({ classroom_id: classroomId, student_id: teacher.id });
    expect(error).not.toBeNull();
  });
});

describe("deactivation takes effect immediately", () => {
  it("an already issued token loses all access, and sign-in and refresh are refused", async () => {
    const victim = await createTestUser("teacher");
    const client = await signIn(victim);
    expect((await client.from("profiles").select("id")).data!.length).toBeGreaterThan(0);

    const { error } = await asAdmin.from("profiles").update({ is_active: false }).eq("id", victim.id);
    expect(error).toBeNull();

    expect((await client.from("profiles").select("id")).data).toEqual([]);
    expect((await client.from("subjects").select("id")).data).toEqual([]);
    expect((await client.rpc("current_profile")).data).toEqual([]);

    const refreshed = await client.auth.refreshSession();
    expect(refreshed.error).not.toBeNull();

    const again = await anonClient().auth.signInWithPassword({ email: victim.email, password: victim.password });
    expect(again.data.session).toBeNull();
  });
});

describe("last admin guard", () => {
  it("the only active admin cannot be deactivated or demoted", async () => {
    await withPg(async (db) => {
      await db.query("begin");
      try {
        await db.query(`update public.profiles set is_active = false where role = 'academic_admin' and id <> $1`, [admin.id]);
        await expect(db.query(`update public.profiles set is_active = false where id = $1`, [admin.id])).rejects.toThrow(
          /last active academic admin/,
        );
      } finally {
        await db.query("rollback");
      }
    });
  });
});

describe("audit log is append-only (security test 13)", () => {
  it("authenticated roles cannot insert, update or delete", async () => {
    for (const client of [asStudent, asTeacher, asAdmin]) {
      expect((await client.from("audit_logs").insert({ action: "x", entity_type: "x" })).error).not.toBeNull();
      expect((await client.from("audit_logs").update({ action: "x" }).gt("id", 0)).error).not.toBeNull();
      expect((await client.from("audit_logs").delete().gt("id", 0)).error).not.toBeNull();
    }
  });

  it("service role cannot insert, update or delete through the API", async () => {
    expect((await service.from("audit_logs").insert({ action: "x", entity_type: "x" })).error).not.toBeNull();
    expect((await service.from("audit_logs").update({ action: "x" }).gt("id", 0)).error).not.toBeNull();
    expect((await service.from("audit_logs").delete().gt("id", 0)).error).not.toBeNull();
  });

  it("even the table owner is stopped by the trigger", async () => {
    await withPg(async (db) => {
      await expect(db.query(`update public.audit_logs set action = 'x'`)).rejects.toThrow(/append-only/);
      await expect(db.query(`delete from public.audit_logs`)).rejects.toThrow(/append-only/);
      await expect(db.query(`truncate public.audit_logs`)).rejects.toThrow(/append-only/);
    });
  });
});

describe("login throttling", () => {
  const begin = async (identifier: string, ip: string | null = "203.0.113.7") =>
    (await service.rpc("svc_login_begin", { p_identifier: identifier, p_ip: ip })).data as number | null;
  const failures = async (identifier: string) =>
    (await withPg((db) => db.query(`select count(*)::int n from app.login_attempts where identifier = $1 and not success`, [identifier]))).rows[0].n as number;

  it("blocks a sign-in name after 10 failures from one address, and a password reset clears it", async () => {
    const target = await createTestUser("student");
    const identifier = target.email.toLowerCase();
    for (let i = 0; i < 10; i++) expect(await begin(identifier)).not.toBeNull();
    expect(await begin(identifier)).toBeNull();
    // A refused attempt is not recorded: being blocked does not extend the block.
    expect(await failures(identifier)).toBe(10);

    const { error } = await asAdmin.rpc("admin_password_was_reset", { p_user_id: target.id });
    expect(error).toBeNull();
    expect(await begin(identifier)).not.toBeNull();
    const flag = await withPg((db) => db.query(`select must_change_password from public.profiles where id = $1`, [target.id]));
    expect(flag.rows[0].must_change_password).toBe(true);
  });

  it("ten failures from one address do not lock the account for another address; thirty in total do", async () => {
    const identifier = `${unique("victim")}@example.test`;
    for (let i = 0; i < 10; i++) await begin(identifier, "198.51.100.1");
    expect(await begin(identifier, "198.51.100.1")).toBeNull();
    expect(await begin(identifier, "198.51.100.2")).not.toBeNull();
    for (let i = 0; i < 9; i++) await begin(identifier, "198.51.100.2");
    for (let i = 0; i < 10; i++) await begin(identifier, "198.51.100.3");
    expect(await failures(identifier)).toBe(30);
    expect(await begin(identifier, "198.51.100.4")).toBeNull();
  });

  it("the check and the record are one step: 40 parallel guesses cannot all get through", async () => {
    const identifier = `${unique("race")}@example.test`;
    const results = await Promise.all(Array.from({ length: 40 }, () => begin(identifier, "198.51.100.9")));
    expect(results.filter((r) => r !== null)).toHaveLength(10);
  });

  it("a successful sign-in clears the failures and writes an audit row with the address", async () => {
    const target = await createTestUser("student");
    const identifier = target.email.toLowerCase();
    for (let i = 0; i < 5; i++) await begin(identifier, "198.51.100.20");
    const id = await begin(identifier, "198.51.100.20");
    await service.rpc("svc_login_finish", { p_attempt_id: id, p_success: true, p_user_id: target.id });
    expect(await failures(identifier)).toBe(0);
    const audit = await withPg((db) => db.query(
      `select action, host(ip) ip, actor_role from public.audit_logs where entity_id = $1 and action like 'auth.login%' order by id desc limit 1`, [target.id]));
    expect(audit.rows[0]).toEqual({ action: "auth.login", ip: "198.51.100.20", actor_role: "student" });
  });

  it("old rows are pruned", async () => {
    const identifier = `${unique("old")}@example.test`;
    await withPg(async (db) => {
      await db.query(`insert into app.login_attempts (identifier, success, created_at) values ($1, false, now() - interval '2 days')`, [identifier]);
      await db.query(`select app.prune_login_attempts()`);
    });
    expect(await failures(identifier)).toBe(0);
  });
});
