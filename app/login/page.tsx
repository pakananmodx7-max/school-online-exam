import { env } from "@/lib/env";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold">ระบบสอบออนไลน์</h1>
        <p className="mt-1 text-sm text-slate-600">
          นักเรียนใช้รหัสนักเรียน ครูและฝ่ายวิชาการใช้อีเมล
        </p>
        <LoginForm turnstileSiteKey={env.turnstileSiteKey} />
      </div>
    </main>
  );
}
