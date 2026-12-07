"use client";

import { useEffect, useState, type FormEvent } from "react";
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

type Subject = { id: string; code: string; name: string; is_active: boolean };
type Loaded = { key: number; items?: Subject[]; error?: string };

export function SubjectsManager() {
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);
  const [editing, setEditing] = useState<Subject | null>(null);
  const [deleting, setDeleting] = useState<Subject | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<{ items: Subject[] }>("/api/admin/subjects");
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

  async function create(e: FormEvent) {
    e.preventDefault();
    if (await run(() => api("/api/admin/subjects", { body: { code: code.trim(), name: name.trim() } }), "เพิ่มรายวิชาแล้ว")) {
      setCode("");
      setName("");
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-semibold">รายวิชา</h1>

      <form onSubmit={create} className={`${cardCls} mt-4 grid gap-3 sm:grid-cols-3`} aria-label="เพิ่มรายวิชา">
        <div>
          <label htmlFor="s-code" className={labelCls}>รหัสวิชา</label>
          <input
            id="s-code"
            required
            maxLength={20}
            pattern="[A-Za-z0-9_\-]{1,20}"
            title="ตัวอักษร ตัวเลข - หรือ _ ไม่เกิน 20 ตัว"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <label htmlFor="s-name" className={labelCls}>ชื่อวิชา</label>
          <input id="s-name" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </div>
        <div className="flex items-end">
          <button type="submit" className={btnPrimary} disabled={busy}>
            เพิ่มรายวิชา
          </button>
        </div>
      </form>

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
      {!loading && loaded?.items?.length === 0 ? <p className="mt-4 text-sm text-slate-600">ยังไม่มีรายวิชา</p> : null}

      {loaded?.items && loaded.items.length > 0 ? (
        <div className={tableWrap}>
          <table className="w-full min-w-[40rem]">
            <caption className="sr-only">รายวิชา</caption>
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                <th scope="col" className={thCls}>รหัสวิชา</th>
                <th scope="col" className={thCls}>ชื่อวิชา</th>
                <th scope="col" className={thCls}>สถานะ</th>
                <th scope="col" className={thCls}>จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loaded.items.map((s) => (
                <tr key={s.id}>
                  <td className={tdCls}>{s.code}</td>
                  <td className={tdCls}>{s.name}</td>
                  <td className={tdCls}>{s.is_active ? "ใช้งาน" : "ปิดใช้งาน"}</td>
                  <td className={tdCls}>
                    <div className="flex flex-wrap gap-1">
                      <button type="button" className={btnSmall} disabled={busy} onClick={() => setEditing(s)}>
                        แก้ไข
                      </button>
                      <button
                        type="button"
                        className={btnSmall}
                        disabled={busy}
                        onClick={() =>
                          run(
                            () => api(`/api/admin/subjects/${s.id}`, { method: "PATCH", body: { code: s.code, name: s.name, is_active: !s.is_active } }),
                            s.is_active ? "ปิดใช้งานรายวิชาแล้ว" : "เปิดใช้งานรายวิชาแล้ว",
                          )
                        }
                      >
                        {s.is_active ? "ปิดใช้งาน" : "เปิดใช้งาน"}
                      </button>
                      <button type="button" className={btnSmallDanger} disabled={busy} onClick={() => setDeleting(s)}>
                        ลบ
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {editing ? (
        <EditForm
          key={editing.id}
          subject={editing}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={async (body) => {
            if (await run(() => api(`/api/admin/subjects/${editing.id}`, { method: "PATCH", body }), "บันทึกรายวิชาแล้ว")) {
              setEditing(null);
            }
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        title="ลบรายวิชา"
        message={`ต้องการลบรายวิชา ${deleting?.code ?? ""} ${deleting?.name ?? ""} หรือไม่ (หากมีการใช้งานอยู่จะลบไม่ได้)`}
        confirmLabel="ลบ"
        busy={busy}
        onConfirm={async () => {
          const target = deleting;
          if (!target) return;
          await run(() => api(`/api/admin/subjects/${target.id}`, { method: "DELETE" }), "ลบรายวิชาแล้ว");
          setDeleting(null);
        }}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function EditForm({
  subject,
  busy,
  onCancel,
  onSave,
}: {
  subject: Subject;
  busy: boolean;
  onCancel: () => void;
  onSave: (body: { code: string; name: string; is_active: boolean }) => void;
}) {
  const [code, setCode] = useState(subject.code);
  const [name, setName] = useState(subject.name);
  const [active, setActive] = useState(subject.is_active);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ code: code.trim(), name: name.trim(), is_active: active });
      }}
      className={`${cardCls} mt-4 grid gap-3 sm:grid-cols-3`}
      aria-label="แก้ไขรายวิชา"
    >
      <div>
        <label htmlFor="se-code" className={labelCls}>รหัสวิชา</label>
        <input id="se-code" required maxLength={20} pattern="[A-Za-z0-9_\-]{1,20}" value={code} onChange={(e) => setCode(e.target.value)} className={inputCls} />
      </div>
      <div>
        <label htmlFor="se-name" className={labelCls}>ชื่อวิชา</label>
        <input id="se-name" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
      </div>
      <div className="flex items-end">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          ใช้งาน
        </label>
      </div>
      <div className="flex gap-2 sm:col-span-3">
        <button type="submit" className={btnPrimary} disabled={busy}>
          บันทึก
        </button>
        <button type="button" className={btnSecondary} onClick={onCancel} disabled={busy}>
          ยกเลิก
        </button>
      </div>
    </form>
  );
}
