"use client";

import { Fragment, useEffect, useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import { ConfirmDialog } from "./confirm-dialog";
import {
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
} from "./ui";

type Classroom = { id: string; name: string; grade_level: string; academic_year: number; student_count: number };
type Loaded = { key: number; items?: Classroom[]; error?: string };
type Body = { name: string; grade_level: string; academic_year: number };

const currentYear = () => new Date().getFullYear() + 543;

export function ClassroomsManager() {
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [editing, setEditing] = useState<Classroom | null>(null);
  const [deleting, setDeleting] = useState<Classroom | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<{ items: Classroom[] }>("/api/admin/classrooms");
      if (cancelled) return;
      setLoaded(r.ok ? { key: reload, items: r.data.items } : { key: reload, error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const loading = loaded?.key !== reload;

  async function run(fn: () => ReturnType<typeof api>, okText: string) {
    if (busy) return false;
    setBusy(true);
    setMessage(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) {
      setMessage({ kind: "error", text: errorText(r.error) });
      return false;
    }
    setMessage({ kind: "ok", text: okText });
    setReload((n) => n + 1);
    return true;
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold">ห้องเรียน</h1>

      <ClassroomForm
        key="new"
        title="เพิ่มห้องเรียน"
        idPrefix="c-new"
        submitLabel="เพิ่มห้องเรียน"
        busy={busy}
        resetOnSave
        onSave={(body) => run(() => api("/api/admin/classrooms", { body }), "เพิ่มห้องเรียนแล้ว")}
      />

      {message ? (
        <p role={message.kind === "error" ? "alert" : "status"} className={`mt-4 ${message.kind === "error" ? errorCls : noticeCls}`}>
          {message.text}
        </p>
      ) : null}

      {loading ? <p className="mt-4 text-sm text-slate-600" role="status">กำลังโหลด…</p> : null}
      {!loading && loaded?.error ? (
        <p role="alert" className={`mt-4 ${errorCls}`}>
          {loaded.error}{" "}
          <button type="button" className="underline" onClick={() => setReload((n) => n + 1)}>
            ลองใหม่
          </button>
        </p>
      ) : null}
      {!loading && loaded?.items?.length === 0 ? <p className="mt-4 text-sm text-slate-600">ยังไม่มีห้องเรียน</p> : null}

      {loaded?.items && loaded.items.length > 0 ? (
        <div className={tableWrap}>
          <table className="w-full min-w-[44rem]">
            <caption className="sr-only">ห้องเรียน</caption>
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th scope="col" className={thCls}>ชื่อห้อง</th>
                <th scope="col" className={thCls}>ระดับชั้น</th>
                <th scope="col" className={thCls}>ปีการศึกษา</th>
                <th scope="col" className={thCls}>จำนวนนักเรียน</th>
                <th scope="col" className={thCls}>จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loaded.items.map((c) => (
                <Fragment key={c.id}>
                  <tr>
                    <td className={tdCls}>{c.name}</td>
                    <td className={tdCls}>{c.grade_level}</td>
                    <td className={tdCls}>{c.academic_year}</td>
                    <td className={tdCls}>{c.student_count}</td>
                    <td className={tdCls}>
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          className={btnSmall}
                          aria-expanded={expanded === c.id}
                          onClick={() => setExpanded(expanded === c.id ? null : c.id)}
                        >
                          {expanded === c.id ? "ซ่อนรายชื่อ" : "ดูรายชื่อ"}
                        </button>
                        <button type="button" className={btnSmall} disabled={busy} onClick={() => setEditing(c)}>
                          แก้ไข
                        </button>
                        <button type="button" className={btnSmallDanger} disabled={busy} onClick={() => setDeleting(c)}>
                          ลบ
                        </button>
                      </div>
                    </td>
                  </tr>
                  {expanded === c.id ? (
                    <tr>
                      <td colSpan={5} className="bg-slate-50 px-3 py-3">
                        <Members classroom={c} onChanged={() => setReload((n) => n + 1)} />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {editing ? (
        <ClassroomForm
          key={editing.id}
          title={`แก้ไขห้องเรียน ${editing.name}`}
          idPrefix="c-edit"
          submitLabel="บันทึก"
          initial={editing}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={async (body) => {
            const ok = await run(() => api(`/api/admin/classrooms/${editing.id}`, { method: "PATCH", body }), "บันทึกห้องเรียนแล้ว");
            if (ok) setEditing(null);
            return ok;
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        title="ลบห้องเรียน"
        message={`ต้องการลบห้องเรียน ${deleting?.name ?? ""} หรือไม่ การลบจะนำนักเรียนทั้งหมดออกจากห้องนี้ (ไม่ลบบัญชีนักเรียน)`}
        confirmLabel="ลบห้องเรียน"
        busy={busy}
        onConfirm={async () => {
          const target = deleting;
          if (!target) return;
          await run(() => api(`/api/admin/classrooms/${target.id}`, { method: "DELETE" }), "ลบห้องเรียนแล้ว");
          setDeleting(null);
          if (expanded === target.id) setExpanded(null);
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function ClassroomForm({
  title,
  idPrefix,
  submitLabel,
  initial,
  busy,
  resetOnSave,
  onCancel,
  onSave,
}: {
  title: string;
  idPrefix: string;
  submitLabel: string;
  initial?: Classroom;
  busy: boolean;
  resetOnSave?: boolean;
  onCancel?: () => void;
  onSave: (body: Body) => Promise<boolean> | Promise<void> | void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [grade, setGrade] = useState(initial?.grade_level ?? "");
  const [year, setYear] = useState(String(initial?.academic_year ?? currentYear()));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await onSave({ name: name.trim(), grade_level: grade.trim(), academic_year: Number(year) });
    if (ok && resetOnSave) {
      setName("");
      setGrade("");
    }
  }

  return (
    <form onSubmit={submit} className={`${cardCls} mt-4 grid gap-3 sm:grid-cols-4`} aria-label={title}>
      <h2 className="font-semibold sm:col-span-4">{title}</h2>
      <div>
        <label htmlFor={`${idPrefix}-name`} className={labelCls}>ชื่อห้อง (เช่น ม.1/1)</label>
        <input id={`${idPrefix}-name`} required maxLength={50} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-grade`} className={labelCls}>ระดับชั้น (เช่น ม.1)</label>
        <input id={`${idPrefix}-grade`} required maxLength={20} value={grade} onChange={(e) => setGrade(e.target.value)} className={inputCls} />
      </div>
      <div>
        <label htmlFor={`${idPrefix}-year`} className={labelCls}>ปีการศึกษา (พ.ศ.)</label>
        <input
          id={`${idPrefix}-year`}
          type="number"
          required
          min={2000}
          max={2700}
          step={1}
          value={year}
          onChange={(e) => setYear(e.target.value)}
          className={inputCls}
        />
      </div>
      <div className="flex items-end gap-2">
        <button type="submit" className={btnPrimary} disabled={busy}>
          {submitLabel}
        </button>
        {onCancel ? (
          <button type="button" className={btnSecondary} onClick={onCancel} disabled={busy}>
            ยกเลิก
          </button>
        ) : null}
      </div>
    </form>
  );
}

type Member = { id: string; full_name: string; student_code: string | null; is_active: boolean };
type MembersLoaded = { key: number; items?: Member[]; error?: string };

function Members({ classroom, onChanged }: { classroom: Classroom; onChanged: () => void }) {
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<MembersLoaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<Member | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<{ items: Member[] }>(`/api/admin/classrooms/${classroom.id}/students`);
      if (cancelled) return;
      setLoaded(r.ok ? { key: reload, items: r.data.items } : { key: reload, error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [classroom.id, reload]);

  const loading = loaded?.key !== reload;

  async function remove() {
    const target = removing;
    if (!target || busy) return;
    setBusy(true);
    setError("");
    const r = await api(`/api/admin/classrooms/${classroom.id}/students`, {
      method: "PUT",
      body: { add: [], remove: [target.id] },
    });
    setBusy(false);
    setRemoving(null);
    if (!r.ok) {
      setError(errorText(r.error));
      return;
    }
    setReload((n) => n + 1);
    onChanged();
  }

  return (
    <div>
      <h3 className="text-sm font-semibold">รายชื่อนักเรียนในห้อง {classroom.name}</h3>
      {loading ? <p className="mt-2 text-sm text-slate-600" role="status">กำลังโหลด…</p> : null}
      {!loading && loaded?.error ? (
        <p role="alert" className={`mt-2 ${errorCls}`}>
          {loaded.error}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className={`mt-2 ${errorCls}`}>
          {error}
        </p>
      ) : null}
      {!loading && loaded?.items?.length === 0 ? <p className="mt-2 text-sm text-slate-600">ยังไม่มีนักเรียนในห้องนี้</p> : null}
      {loaded?.items && loaded.items.length > 0 ? (
        <table className="mt-2 w-full bg-white">
          <caption className="sr-only">นักเรียนในห้อง {classroom.name}</caption>
          <thead className="border-b border-slate-200">
            <tr>
              <th scope="col" className={thCls}>รหัสนักเรียน</th>
              <th scope="col" className={thCls}>ชื่อ-นามสกุล</th>
              <th scope="col" className={thCls}>สถานะ</th>
              <th scope="col" className={thCls}>จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loaded.items.map((m) => (
              <tr key={m.id}>
                <td className={tdCls}>{m.student_code ?? "-"}</td>
                <td className={tdCls}>{m.full_name}</td>
                <td className={tdCls}>{m.is_active ? "ใช้งาน" : "ระงับ"}</td>
                <td className={tdCls}>
                  <button type="button" className={btnSmallDanger} disabled={busy} onClick={() => setRemoving(m)}>
                    นำออกจากห้อง
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        title="นำนักเรียนออกจากห้อง"
        message={`ต้องการนำ ${removing?.full_name ?? ""} ออกจากห้อง ${classroom.name} หรือไม่`}
        confirmLabel="นำออก"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
