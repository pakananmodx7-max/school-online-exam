import fs from "node:fs";
import path from "node:path";

function loadDotEnv(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2];
  }
}
loadDotEnv(path.resolve(__dirname, "../../.env.local"));

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. Run "npx supabase start" and create .env.local (see README).`);
  return value;
}

export const testEnv = {
  supabaseUrl: need("SUPABASE_URL"),
  publishableKey: need("SUPABASE_PUBLISHABLE_KEY"),
  serviceRoleKey: need("SUPABASE_SERVICE_ROLE_KEY"),
  databaseUrl: process.env.TEST_DATABASE_URL || "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
  appPort: Number(process.env.TEST_APP_PORT || 3210),
  get appUrl() {
    return process.env.TEST_APP_URL || `http://127.0.0.1:${this.appPort}`;
  },
  studentEmailDomain: process.env.STUDENT_EMAIL_DOMAIN || "students.exam.invalid",
};
