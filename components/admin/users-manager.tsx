"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import { ConfirmDialog } from "./confirm-dialog";
import { TempPasswordPanel } from "./temp-password-panel";
import {
  ROLE_LABEL,
  btnPrimary,
  btnSecondary,
  btnSmall,
  btnSmallDanger,
  cardCls,
  errorCls,
  inputCls,
  labelCls,
  noticeCls,
  tableWrap,
  tdCls,
  thCls,
  type Role,
} from "./ui";

type UserItem = {
  id: string;
  role: Role;
  full_name: string;
  email: string | null;
  student_code: string | null;
  is_active: boolean;
  must_change_password: boolean;
  created_at: string;
  classrooms: { id: string; name: string; academic_year: number }[];
};
type UserList = { items: UserItem[]; total: number; page: number; page_size: number };
type Classroom = { id: string; name: string; grade_level: string; academic_year: number; student_count: number };
type Loaded = { key: string; data?: UserList; error?: string };

const PAGE_SIZE = 50;

export function UsersManager() {
  const [role, setRole] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [classroomId, setClassroomId] = useState("");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [password, setPassword] = useState<{ title: string; value: string } | null>(null);
  const [resetTarget, setResetTarget] = useState<UserItem | null>(null);
  const [editing, setEditing] = useState<UserItem | null>(null);
  const [showAdd, setShowAdd] = useState(false);

  const key = JSON.stringify([role, q, classroomId, page, reload]);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<{ items: Classroom[] }>("/api/admin/classrooms");
      if (!cancelled && r.ok) setClassrooms(r.data.items);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
      if (role) params.set("role", role);
      if (q) params.set("q", q);
      if (classroomId) params.set("classroom_id", classroomId);
      const r = await api<UserList>(`/api/admin/users?${params.toString()}`);
      if (cancelled) return;
      setLoaded(r.ok ? { key, data: r.data } : { key, error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [key, role, q, classroomId, page]);

  const loading = loaded?.key !== key;
  const data = loaded?.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  async function patch(user: UserItem, body: Record<string, unknown>, okText: string) {
    if (busyId) return false;
    setBusyId(user.id);
    setMessage(null);
    const r = await api(`/api/admin/users/${user.id}`, { method: "PATCH", body });
    setBusyId(null);
    if (!r.ok) {
      setMessage({ kind: "error", text: errorText(r.error) });
      return false;
    }
    setMessage({ kind: "ok", text: okText });
    setReload((n) => n + 1);
    return true;
  }

  async function doReset() {
    const user = resetTarget;
    if (!user || busyId) return;
    setBusyId(user.id);
    setMessage(null);
    const r = await api<{ temporary_password: string }>(`/api/admin/users/${user.id}/reset-password`, {
      method: "POST",
    });
    setBusyId(null);
    setResetTarget(null);
    if (!r.ok) {
      setMessage({ kind: "error", text: errorText(r.error) });
      return;
    }
    setPassword({
      title: `รหัสผ่านชั่วคราวใหม่ของ ${user.full_name} (${user.student_code ?? user.email ?? ""})`,
      value: r.data.temporary_password,
    });
    setReload((n) => n + 1);
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">จัดการผู้ใช้</h1>
        <button type="button" className={btnPrimary} onClick={() => setShowAdd((v) => !v)} aria-expanded={showAdd}>
          {showAdd ? "ปิดแบบฟอร์ม" : "เพิ่มผู้ใช้"}
        </button>
      </div>

      {showAdd ? (
        <AddUserForm
          classrooms={classrooms}
          onCreated={(name, pw) => {
            setPassword({ title: `สร้างบัญชีของ ${name} สำเร็จ`, value: pw });
            setReload((n) => n + 1);
          }}
        />
      ) : null}

      {password ? (
        <TempPasswordPanel title={password.title} password={password.value} onDismiss={() => setPassword(null)} />
      ) : null}

      {message ? (
        <p role={message.kind === "error" ? "alert" : "status"} className={`mt-4 ${message.kind === "error" ? errorCls : noticeCls}`}>
          {message.text}
        </p>
      ) : null}

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div>
          <label htmlFor="f-role" className={labelCls}>บทบาท</label>
          <select
            id="f-role"
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(1);
            }}
            className={inputCls}
          >
            <option value="">ทั้งหมด</option>
            <option value="student">นักเรียน</option>
            <option value="teacher">ครู</option>
            <option value="academic_admin">ฝ่ายวิชาการ</option>
          </select>
        </div>
        <div>
          <label htmlFor="f-q" className={labelCls}>ค้นหา (ชื่อ รหัส หรืออีเมล)</label>
          <input id="f-q" type="search" value={search} onChange={(e) => setSearch(e.target.value)} className={inputCls} />
        </div>
        <div>
          <label htmlFor="f-class" className={labelCls}>ห้องเรียน</label>
          <select
            id="f-class"
            value={classroomId}
            onChange={(e) => {
              setClassroomId(e.target.value);
              setPage(1);
            }}
            className={inputCls}
          >
            <option value="">ทั้งหมด</option>
            {classrooms.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.academic_year})
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading ? <p className="mt-4 text-sm text-slate-600" role="status">กำลังโหลด…</p> : null}
      {!loading && loaded?.error ? (
        <p role="alert" className={`mt-4 ${errorCls}`}>
          {loaded.error}{" "}
          <button type="button" className="underline" onClick={() => setReload((n) => n + 1)}>
            ลองใหม่
          </button>
        </p>
      ) : null}
      {!loading && data && data.items.length === 0 ? <p className="mt-4 text-sm text-slate-600">ไม่พบผู้ใช้</p> : null}

      {data && data.items.length > 0 ? (
        <>
          <div className={tableWrap}>
            <table className="w-full min-w-[56rem]">
              <caption className="sr-only">รายชื่อผู้ใช้</caption>
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th scope="col" className={thCls}>รหัส/อีเมล</th>
                  <th scope="col" className={thCls}>ชื่อ-นามสกุล</th>
                  <th scope="col" className={thCls}>บทบาท</th>
                  <th scope="col" className={thCls}>ห้อง</th>
                  <th scope="col" className={thCls}>สถานะ</th>
                  <th scope="col" className={thCls}>จัดการ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((u) => (
                  <tr key={u.id} className={u.is_active ? "" : "bg-slate-50 text-slate-500"}>
                    <td className={tdCls}>{u.student_code ?? u.email ?? "-"}</td>
                    <td className={tdCls}>{u.full_name}</td>
                    <td className={tdCls}>{ROLE_LABEL[u.role]}</td>
                    <td className={tdCls}>{u.classrooms.map((c) => c.name).join(", ") || "-"}</td>
                    <td className={tdCls}>
                      <span>{u.is_active ? "ใช้งาน" : "ระงับ"}</span>
                      {u.must_change_password ? (
                        <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
                          รหัสผ่านชั่วคราว
                        </span>
                      ) : null}
                    </td>
                    <td className={tdCls}>
                      <div className="flex flex-wrap gap-1">
                        <button type="button" className={btnSmall} disabled={busyId !== null} onClick={() => setEditing(u)}>
                          แก้ไข
                        </button>
                        <button type="button" className={btnSmall} disabled={busyId !== null} onClick={() => setResetTarget(u)}>
                          รีเซ็ตรหัสผ่าน
                        </button>
                        <button
                          type="button"
                          className={u.is_active ? btnSmallDanger : btnSmall}
                          disabled={busyId !== null}
                          onClick={() =>
                            patch(u, { is_active: !u.is_active }, u.is_active ? "ระงับผู้ใช้แล้ว" : "เปิดใช้งานผู้ใช้แล้ว")
                          }
                        >
                          {u.is_active ? "ระงับ" : "เปิดใช้งาน"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav aria-label="แบ่งหน้า" className="mt-4 flex items-center gap-3 text-sm">
            <button type="button" className={btnSecondary} disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
              ก่อนหน้า
            </button>
            <span>
              หน้า {page} / {totalPages} (ทั้งหมด {data.total.toLocaleString("th-TH")} คน)
            </span>
            <button
              type="button"
              className={btnSecondary}
              disabled={page >= totalPages || loading}
              onClick={() => setPage(page + 1)}
            >
              ถัดไป
            </button>
          </nav>
        </>
      ) : null}

      {editing ? (
        <EditPanel
          key={editing.id}
          user={editing}
          busy={busyId === editing.id}
          onCancel={() => setEditing(null)}
          onSave={async (body) => {
            if (Object.keys(body).length === 0) {
              setEditing(null);
              return;
            }
            if (await patch(editing, body, "บันทึกข้อมูลแล้ว")) setEditing(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={resetTarget !== null}
        title="รีเซ็ตรหัสผ่าน"
        message={`ต้องการรีเซ็ตรหัสผ่านของ ${resetTarget?.full_name ?? ""} หรือไม่ รหัสผ่านเดิมจะใช้ไม่ได้ทันที`}
        confirmLabel="รีเซ็ตรหัสผ่าน"
        busy={busyId !== null}
        onConfirm={doReset}
        onCancel={() => setResetTarget(null)}
      />
    </div>
  );
}

function EditPanel({
  user,
  busy,
  onCancel,
  onSave,
}: {
  user: UserItem;
  busy: boolean;
  onCancel: () => void;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const [name, setName] = useState(user.full_name);
  const [role, setRole] = useState<Role>(user.role);

  function submit(e: FormEvent) {
    e.preventDefault();
    const body: Record<string, unknown> = {};
    if (name.trim() !== user.full_name) body.full_name = name.trim();
    if (user.role !== "student" && role !== user.role) body.role = role;
    onSave(body);
  }

  return (
    <form onSubmit={submit} className={`${cardCls} mt-4 space-y-3`} aria-label="แก้ไขผู้ใช้">
      <h2 className="font-semibold">แก้ไขผู้ใช้: {user.student_code ?? user.email}</h2>
      <div>
        <label htmlFor="e-name" className={labelCls}>ชื่อ-นามสกุล</label>
        <input id="e-name" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
      </div>
      {user.role !== "student" ? (
        <div>
          <label htmlFor="e-role" className={labelCls}>บทบาท</label>
          <select id="e-role" value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputCls}>
            <option value="teacher">ครู</option>
            <option value="academic_admin">ฝ่ายวิชาการ</option>
          </select>
        </div>
      ) : null}
      <div className="flex gap-2">
        <button type="submit" className={btnPrimary} disabled={busy || !name.trim()}>
          {busy ? "กำลังบันทึก…" : "บันทึก"}
        </button>
        <button type="button" className={btnSecondary} onClick={onCancel} disabled={busy}>
          ยกเลิก
        </button>
      </div>
    </form>
  );
}

function AddUserForm({
  classrooms,
  onCreated,
}: {
  classrooms: Classroom[];
  onCreated: (name: string, password: string) => void;
}) {
  const [role, setRole] = useState<Role>("student");
  const [fullName, setFullName] = useState("");
  const [studentCode, setStudentCode] = useState("");
  const [email, setEmail] = useState("");
  const [classroomId, setClassroomId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    const name = fullName.trim();
    let body: Record<string, unknown>;
    if (role === "student") {
      if (!/^[A-Za-z0-9]{3,20}$/.test(studentCode.trim())) {
        setError("รหัสนักเรียนต้องเป็นตัวอักษรหรือตัวเลข 3-20 ตัว");
        return;
      }
      body = { role, full_name: name, student_code: studentCode.trim(), ...(classroomId ? { classroom_id: classroomId } : {}) };
    } else {
      body = { role, full_name: name, email: email.trim() };
    }
    setBusy(true);
    const r = await api<{ id: string; temporary_password: string }>("/api/admin/users", { body });
    setBusy(false);
    if (!r.ok) {
      setError(errorText(r.error));
      return;
    }
    onCreated(name, r.data.temporary_password);
    setFullName("");
    setStudentCode("");
    setEmail("");
  }

  return (
    <form onSubmit={submit} className={`${cardCls} mt-4 grid gap-3 sm:grid-cols-2`} aria-label="เพิ่มผู้ใช้">
      <div>
        <label htmlFor="a-role" className={labelCls}>บทบาท</label>
        <select id="a-role" value={role} onChange={(e) => setRole(e.target.value as Role)} className={inputCls}>
          <option value="student">นักเรียน</option>
          <option value="teacher">ครู</option>
          <option value="academic_admin">ฝ่ายวิชาการ</option>
        </select>
      </div>
      <div>
        <label htmlFor="a-name" className={labelCls}>ชื่อ-นามสกุล</label>
        <input id="a-name" required maxLength={200} value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} />
      </div>
      {role === "student" ? (
        <>
          <div>
            <label htmlFor="a-code" className={labelCls}>รหัสนักเรียน (ตัวอักษร/ตัวเลข 3-20 ตัว)</label>
            <input
              id="a-code"
              required
              minLength={3}
              maxLength={20}
              pattern="[A-Za-z0-9]{3,20}"
              value={studentCode}
              onChange={(e) => setStudentCode(e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor="a-class" className={labelCls}>ห้องเรียน (ไม่บังคับ)</label>
            <select id="a-class" value={classroomId} onChange={(e) => setClassroomId(e.target.value)} className={inputCls}>
              <option value="">ไม่ระบุ</option>
              {classrooms.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.academic_year})
                </option>
              ))}
            </select>
          </div>
        </>
      ) : (
        <div>
          <label htmlFor="a-email" className={labelCls}>อีเมล</label>
          <input id="a-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} />
        </div>
      )}
      {error ? (
        <p role="alert" className={`${errorCls} sm:col-span-2`}>
          {error}
        </p>
      ) : null}
      <div className="sm:col-span-2">
        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? "กำลังสร้าง…" : "สร้างบัญชี"}
        </button>
      </div>
    </form>
  );
}
