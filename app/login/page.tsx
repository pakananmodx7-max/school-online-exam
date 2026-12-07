import { Icon } from "@/components/ui/icons";
import { env } from "@/lib/env";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-brand-800 p-10 text-white lg:flex" aria-hidden="true">
        <div className="flex items-center gap-3 text-lg font-semibold">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white/15">
            <Icon name="clipboard" className="size-6" />
          </span>
          ระบบสอบออนไลน์
        </div>
        <div>
          <p className="text-3xl font-semibold leading-snug">สอบออนไลน์ของโรงเรียน<br />ใช้งานง่ายสำหรับครูและนักเรียน</p>
          <ul className="mt-8 space-y-3 text-brand-100">
            {["บันทึกคำตอบอัตโนมัติระหว่างทำข้อสอบ", "เวลาสอบนับจากเซิร์ฟเวอร์ ตรงกันทุกเครื่อง", "ไม่ใช้กล้องและไมโครโฟน"].map((text) => (
              <li key={text} className="flex items-center gap-3">
                <Icon name="check" className="size-5 text-white" />
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-sm text-brand-200">ใช้ได้บนคอมพิวเตอร์ Chromebook และ iPad</p>
      </section>

      <section className="flex items-center justify-center bg-canvas px-4 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <span className="flex size-10 items-center justify-center rounded-xl bg-brand-700 text-white">
              <Icon name="clipboard" className="size-6" />
            </span>
            <span className="text-lg font-semibold">ระบบสอบออนไลน์</span>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
            <h1 className="text-2xl font-semibold">เข้าสู่ระบบ</h1>
            <p className="mt-1 text-ink-muted">นักเรียนใช้รหัสนักเรียน ครูและฝ่ายวิชาการใช้อีเมล</p>
            <LoginForm turnstileSiteKey={env.turnstileSiteKey} />
          </div>
          <p className="mt-4 text-center text-sm text-ink-muted">ลืมรหัสผ่าน กรุณาติดต่อฝ่ายวิชาการของโรงเรียน</p>
        </div>
      </section>
    </main>
  );
}
