import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import pg from "pg";
import { testEnv } from "./env";

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

export const service = createClient(testEnv.supabaseUrl, testEnv.serviceRoleKey, noSession);
export const anonClient = () => createClient(testEnv.supabaseUrl, testEnv.publishableKey, noSession);

/** Direct superuser connection, for arranging data and for owner-level assertions. */
export async function withPg<T>(fn: (client: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: testEnv.databaseUrl });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

export const unique = (prefix = "") => prefix + randomBytes(5).toString("hex");

export type Role = "academic_admin" | "teacher" | "student";
export type TestUser = {
  id: string;
  role: Role;
  email: string;
  identifier: string; // what is typed on the login form
  password: string;
  fullName: string;
  studentCode: string | null;
};

export async function createTestUser(
  role: Role,
  options: { mustChangePassword?: boolean; withProfile?: boolean } = {},
): Promise<TestUser> {
  const tag = unique();
  const studentCode = role === "student" ? `T${tag}` : null;
  const email = studentCode
    ? `${studentCode.toLowerCase()}@${testEnv.studentEmailDomain}`
    : `${role}-${tag}@test.invalid`;
  const password = `Pw-${unique()}-${unique()}`;
  const fullName = `Test ${role} ${tag}`;

  const { data, error } = await service.auth.admin.createUser({ email, password, email_confirm: true });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);

  if (options.withProfile !== false) {
    await withPg((db) =>
      db.query(
        `insert into public.profiles (id, role, full_name, email, student_code, must_change_password)
         values ($1, $2, $3, $4, $5, $6)`,
        [data.user.id, role, fullName, email, studentCode, options.mustChangePassword ?? false],
      ),
    );
  }
  return { id: data.user.id, role, email, identifier: studentCode ?? email, password, fullName, studentCode };
}

/** Signs in straight against Supabase Auth; returns a client holding the user's JWT. */
export async function signIn(user: Pick<TestUser, "email" | "password">): Promise<SupabaseClient> {
  const client = anonClient();
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw new Error(`signIn failed: ${error.message}`);
  return client;
}
