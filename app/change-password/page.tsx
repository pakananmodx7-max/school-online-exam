import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert } from "@/components/ui/states";
import { homeFor } from "@/lib/auth/roles";
import { getSession } from "@/lib/auth/session";
import { ChangePasswordForm } from "./change-password-form";

export default async function ChangePasswordPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  const forced = session.profile.mustChangePassword;
  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-semibold">เปลี่ยนรหัสผ่าน</h1>
        <p className="mt-1 text-ink-muted">{session.profile.fullName}</p>
        {forced ? (
          <div className="mt-4">
            <Alert tone="pending">คุณกำลังใช้รหัสผ่านชั่วคราว กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน</Alert>
          </div>
        ) : null}
        <ChangePasswordForm />
        {!forced ? (
          <p className="mt-4 text-center text-sm">
            <Link href={homeFor(session.profile.role)} className="text-brand-700 hover:underline">
              กลับหน้าหลัก
            </Link>
          </p>
        ) : null}
      </div>
    </main>
  );
}
