"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SelectField, TextField } from "@/components/ui/field";
import { Card, PageHeader } from "@/components/ui/layout";
import { Alert, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { ROLE_LABEL, type Role } from "./labels";
import { TempPasswordPanel } from "./temp-password-panel";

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
  const toast = useToast();
  const [role, setRole] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [classroomId, setClassroomId] = useState("");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [classrooms, setClassrooms] = useState<Classroom[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState("");
  const [password, setPassword] = useState<{ title: string; value: string } | null>(null);
  const [resetTarget, setResetTarget] = useState<UserItem | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<UserItem | null>(null);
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
  const hasFilter = role !== "" || q !== "" || classroomId !== "";

  async function patch(user: UserItem, body: Record<string, unknown>, okText: string) {
    if (busyId) return false;
    setBusyId(user.id);
    setActionError("");
    const r = await api(`/api/admin/users/${user.id}`, { method: "PATCH", body });
    setBusyId(null);
    if (!r.ok) {
      setActionError(errorText(r.error));
      return false;
    }
    toast.success(okText);
    setReload((n) => n + 1);
    return true;
  }

  async function doReset() {
    const user = resetTarget;
    if (!user || busyId) return;
    setBusyId(user.id);
    setActionError("");
    const r = await api<{ temporary_password: string }>(`/api/admin/users/${user.id}/reset-password`, {
      method: "POST",
    });
    setBusyId(null);
    setResetTarget(null);
    if (!r.ok) {
      setActionError(errorText(r.error));
      return;
    }
    setPassword({
      title: `รหัสผ่านชั่วคราวใหม่ของ ${user.full_name} (${user.student_code ?? user.email ?? ""})`,
      value: r.data.temporary_password,
    });
    setReload((n) => n + 1);
  }

  async function doSuspend() {
    const user = suspendTarget;
    if (!user) return;
    await patch(user, { is_active: false }, "ระงับผู้ใช้แล้ว");
    setSuspendTarget(null);
  }

  function clearFilters() {
    setRole("");
    setSearch("");
    setQ("");
    setClassroomId("");
    setPage(1);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="จัดการผู้ใช้"
        description="เพิ่ม แก้ไข ระงับ หรือรีเซ็ตรหัสผ่านของนักเรียน ครู และฝ่ายวิชาการ"
        actions={
          <>
            <Button icon={showAdd ? "close" : "plus"} onClick={() => setShowAdd((v) => !v)} aria-expanded={showAdd}>
              {showAdd ? "ปิดแบบฟอร์ม" : "เพิ่มผู้ใช้"}
            </Button>
            <LinkButton href="/admin/users/import" variant="secondary" icon="upload">
              นำเข้านักเรียนจาก Excel
            </LinkButton>
          </>
        }
      />

      {showAdd ? (
        <Card title="ข้อมูลผู้ใช้ใหม่" description="ระบบจะสร้างรหัสผ่านชั่วคราวให้ และแสดงให้ดูเพียงครั้งเดียว">
          <AddUserForm
            classrooms={classrooms}
            onCreated={(name, pw) => {
              setPassword({ title: `สร้างบัญชีของ ${name} สำเร็จ`, value: pw });
              setReload((n) => n + 1);
            }}
          />
        </Card>
      ) : null}

      {password ? (
        <TempPasswordPanel title={password.title} password={password.value} onDismiss={() => setPassword(null)} />
      ) : null}

      {actionError ? <Alert tone="error">{actionError}</Alert> : null}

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

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField
          id="f-role"
          label="บทบาท"
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setPage(1);
          }}
        >
          <option value="">ทั้งหมด</option>
          <option value="student">นักเรียน</option>
          <option value="teacher">ครู</option>
          <option value="academic_admin">ฝ่ายวิชาการ</option>
        </SelectField>
        <TextField
          id="f-q"
          label="ค้นหา (ชื่อ รหัส หรืออีเมล)"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:col-span-2 lg:col-span-1"
        />
        <SelectField
          id="f-class"
          label="ห้องเรียน"
          value={classroomId}
          onChange={(e) => {
            setClassroomId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">ทั้งหมด</option>
          {classrooms.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} ({c.academic_year})
            </option>
          ))}
        </SelectField>
      </div>

      {loading && !data ? <LoadingState /> : null}
      {!loading && loaded?.error ? (
        <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} />
      ) : null}
      {!loading && data && data.items.length === 0 ? (
        hasFilter ? (
          <EmptyState
            icon="search"
            title="ไม่พบผู้ใช้ที่ตรงกับเงื่อนไข"
            description="ลองเปลี่ยนคำค้นหา หรือล้างตัวกรองเพื่อดูผู้ใช้ทั้งหมด"
            action={
              <Button variant="secondary" onClick={clearFilters}>
                ล้างตัวกรอง
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon="users"
            title="ยังไม่มีผู้ใช้"
            description="เริ่มจากเพิ่มผู้ใช้ทีละคน หรือนำเข้ารายชื่อนักเรียนจากไฟล์ Excel"
            action={
              <Button icon="plus" onClick={() => setShowAdd(true)}>
                เพิ่มผู้ใช้
              </Button>
            }
          />
        )
      ) : null}

      {data && data.items.length > 0 ? (
        <>
          <div className={`${tableWrap} ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            <table className={`${tableCls} min-w-[56rem]`}>
              <caption className="sr-only">รายชื่อผู้ใช้</caption>
              <thead className={theadCls}>
                <tr>
                  <th scope="col" className={thCls}>รหัส/อีเมล</th>
                  <th scope="col" className={thCls}>ชื่อ-นามสกุล</th>
                  <th scope="col" className={thCls}>บทบาท</th>
                  <th scope="col" className={thCls}>ห้อง</th>
                  <th scope="col" className={thCls}>สถานะ</th>
                  <th scope="col" className={thCls}>จัดการ</th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {data.items.map((u) => (
                  <tr key={u.id} className={u.is_active ? "" : "bg-slate-50 text-slate-600"}>
                    <td data-label="รหัส/อีเมล" className={tdCls}>{u.student_code ?? u.email ?? "-"}</td>
                    <td data-label="ชื่อ-นามสกุล" className={tdCls}>{u.full_name}</td>
                    <td data-label="บทบาท" className={tdCls}>{ROLE_LABEL[u.role]}</td>
                    <td data-label="ห้อง" className={tdCls}>{u.classrooms.map((c) => c.name).join(", ") || "-"}</td>
                    <td data-label="สถานะ" className={tdCls}>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={u.is_active ? "success" : "danger"}>{u.is_active ? "ใช้งาน" : "ระงับ"}</Badge>
                        {u.must_change_password ? <Badge tone="pending">รหัสผ่านชั่วคราว</Badge> : null}
                      </div>
                    </td>
                    <td data-label="จัดการ" className={tdCls}>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" disabled={busyId !== null} onClick={() => setEditing(u)}>
                          แก้ไข
                        </Button>
                        <Button variant="secondary" size="sm" disabled={busyId !== null} onClick={() => setResetTarget(u)}>
                          รีเซ็ตรหัสผ่าน
                        </Button>
                        {u.is_active ? (
                          <Button variant="dangerOutline" size="sm" disabled={busyId !== null} onClick={() => setSuspendTarget(u)}>
                            ระงับ
                          </Button>
                        ) : (
                          <Button
                            variant="secondary"
                            size="sm"
                            disabled={busyId !== null}
                            onClick={() => patch(u, { is_active: true }, "เปิดใช้งานผู้ใช้แล้ว")}
                          >
                            เปิดใช้งาน
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav aria-label="แบ่งหน้า" className="flex flex-wrap items-center gap-3 text-sm">
            <Button variant="secondary" size="sm" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)}>
              ก่อนหน้า
            </Button>
            <span>
              หน้า {page} / {totalPages} (ทั้งหมด {data.total.toLocaleString("th-TH")} คน)
            </span>
            <Button variant="secondary" size="sm" disabled={page >= totalPages || loading} onClick={() => setPage(page + 1)}>
              ถัดไป
            </Button>
          </nav>
        </>
      ) : null}

      <ConfirmDialog
        open={resetTarget !== null}
        tone="primary"
        title="รีเซ็ตรหัสผ่าน"
        message={`ต้องการรีเซ็ตรหัสผ่านของ ${resetTarget?.full_name ?? ""} หรือไม่ รหัสผ่านเดิมจะใช้ไม่ได้ทันที และระบบจะแสดงรหัสผ่านชั่วคราวใหม่ให้เพียงครั้งเดียว`}
        confirmLabel="รีเซ็ตรหัสผ่าน"
        busy={busyId !== null}
        onConfirm={doReset}
        onCancel={() => setResetTarget(null)}
      />
      <ConfirmDialog
        open={suspendTarget !== null}
        tone="danger"
        title="ระงับผู้ใช้"
        message={`ต้องการระงับ ${suspendTarget?.full_name ?? ""} หรือไม่ ผู้ใช้จะเข้าสู่ระบบไม่ได้จนกว่าจะเปิดใช้งานอีกครั้ง`}
        confirmLabel="ระงับผู้ใช้"
        busy={busyId !== null}
        onConfirm={doSuspend}
        onCancel={() => setSuspendTarget(null)}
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
    <Card title={`แก้ไขผู้ใช้: ${user.student_code ?? user.email ?? ""}`}>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" aria-label="แก้ไขผู้ใช้">
        <TextField
          id="e-name"
          label="ชื่อ-นามสกุล"
          required
          maxLength={200}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {user.role !== "student" ? (
          <SelectField id="e-role" label="บทบาท" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="teacher">ครู</option>
            <option value="academic_admin">ฝ่ายวิชาการ</option>
          </SelectField>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" busy={busy} busyLabel="กำลังบันทึก…" disabled={!name.trim()}>
            บันทึก
          </Button>
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            ยกเลิก
          </Button>
        </div>
      </form>
    </Card>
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
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2" aria-label="เพิ่มผู้ใช้">
      <SelectField id="a-role" label="บทบาท" value={role} onChange={(e) => setRole(e.target.value as Role)}>
        <option value="student">นักเรียน</option>
        <option value="teacher">ครู</option>
        <option value="academic_admin">ฝ่ายวิชาการ</option>
      </SelectField>
      <TextField
        id="a-name"
        label="ชื่อ-นามสกุล"
        required
        maxLength={200}
        value={fullName}
        onChange={(e) => setFullName(e.target.value)}
      />
      {role === "student" ? (
        <>
          <TextField
            id="a-code"
            label="รหัสนักเรียน (ตัวอักษร/ตัวเลข 3-20 ตัว)"
            required
            minLength={3}
            maxLength={20}
            pattern="[A-Za-z0-9]{3,20}"
            value={studentCode}
            onChange={(e) => setStudentCode(e.target.value)}
          />
          <SelectField id="a-class" label="ห้องเรียน (ไม่บังคับ)" value={classroomId} onChange={(e) => setClassroomId(e.target.value)}>
            <option value="">ไม่ระบุ</option>
            {classrooms.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.academic_year})
              </option>
            ))}
          </SelectField>
        </>
      ) : (
        <TextField
          id="a-email"
          label="อีเมล"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      )}
      {error ? (
        <div className="sm:col-span-2">
          <Alert tone="error">{error}</Alert>
        </div>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" busy={busy} busyLabel="กำลังสร้าง…">
          สร้างบัญชี
        </Button>
      </div>
    </form>
  );
}
