import { requirePageRole } from "@/lib/auth/session";

export default async function AdminHome() {
  const { supabase } = await requirePageRole(["academic_admin"]);
  const count = async (role: string) =>
    (await supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", role).eq("is_active", true))
      .count ?? 0;
  const [students, teachers, classrooms] = await Promise.all([
    count("student"),
    count("teacher"),
    supabase.from("classrooms").select("id", { count: "exact", head: true }).then((r) => r.count ?? 0),
  ]);

  const tiles = [
    { label: "นักเรียนที่ใช้งานอยู่", value: students },
    { label: "ครูที่ใช้งานอยู่", value: teachers },
    { label: "ห้องเรียน", value: classrooms },
  ];

  return (
    <div>
      <h1 className="text-2xl font-semibold">ภาพรวมฝ่ายวิชาการ</h1>
      <dl className="mt-6 grid gap-4 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-lg border border-slate-200 bg-white p-4">
            <dt className="text-sm text-slate-600">{t.label}</dt>
            <dd className="mt-1 text-3xl font-semibold tabular-nums">{t.value.toLocaleString("th-TH")}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 text-sm text-slate-600">
        แดชบอร์ดควบคุมการสอบจะเพิ่มในขั้นถัดไปของการพัฒนา
      </p>
    </div>
  );
}
