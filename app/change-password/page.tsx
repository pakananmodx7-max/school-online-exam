import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth/session";
import { ChangePasswordForm } from "./change-password-form";

export default async function ChangePasswordPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  return (
    <main className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold">เปลี่ยนรหัสผ่าน</h1>
        <p className="mt-1 text-sm text-slate-600">
          {session.profile.mustChangePassword
            ? "คุณกำลังใช้รหัสผ่านชั่วคราว กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน"
            : session.profile.fullName}
        </p>
        <ChangePasswordForm />
      </div>
    </main>
  );
}
