"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TextField } from "@/components/ui/field";
import { Card, PageHeader } from "@/components/ui/layout";
import { Alert, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";

type Subject = { id: string; code: string; name: string; is_active: boolean };
type Loaded = { key: number; items?: Subject[]; error?: string };

export function SubjectsManager() {
  const toast = useToast();
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
  const items = loaded?.items;
  const needle = search.trim().toLowerCase();
  const visible = items?.filter((s) => !needle || s.code.toLowerCase().includes(needle) || s.name.toLowerCase().includes(needle));

  async function run(fn: () => ReturnType<typeof api>, okText: string) {
    if (busy) return false;
    setBusy(true);
    setError("");
    const r = await fn();
    setBusy(false);
    if (!r.ok) {
      setError(errorText(r.error));
      return false;
    }
    toast.success(okText);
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
    <div className="space-y-4">
      <PageHeader title="รายวิชา" description="เพิ่มและจัดการรายวิชาที่ใช้ในการสร้างข้อสอบ" />

      <Card title="เพิ่มรายวิชาใหม่">
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-3" aria-label="เพิ่มรายวิชา">
          <TextField
            id="s-code"
            label="รหัสวิชา"
            required
            maxLength={20}
            pattern="[A-Za-z0-9_\-]{1,20}"
            title="ตัวอักษร ตัวเลข - หรือ _ ไม่เกิน 20 ตัว"
            hint="ตัวอักษร ตัวเลข - หรือ _ ไม่เกิน 20 ตัว"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <TextField
            id="s-name"
            label="ชื่อวิชา"
            required
            maxLength={200}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="sm:pt-6">
            <Button type="submit" icon="plus" busy={busy}>
              เพิ่มรายวิชา
            </Button>
          </div>
        </form>
      </Card>

      {error ? <Alert tone="error">{error}</Alert> : null}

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

      {items && items.length > 0 ? (
        <TextField
          id="subject-search"
          label="ค้นหารายวิชา (รหัสหรือชื่อวิชา)"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:max-w-sm"
        />
      ) : null}

      {loading && !items ? <LoadingState /> : null}
      {!loading && loaded?.error ? <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} /> : null}
      {!loading && items?.length === 0 ? (
        <EmptyState
          icon="book"
          title="ยังไม่มีรายวิชา"
          description="เพิ่มรายวิชาแรกได้จากแบบฟอร์มด้านบน เช่น รหัส MATH101 ชื่อวิชา คณิตศาสตร์"
        />
      ) : null}
      {visible && items && items.length > 0 && visible.length === 0 ? (
        <EmptyState
          icon="search"
          title="ไม่พบรายวิชาที่ค้นหา"
          description="ลองค้นหาด้วยรหัสหรือชื่อวิชาอื่น"
          action={
            <Button variant="secondary" onClick={() => setSearch("")}>
              ล้างการค้นหา
            </Button>
          }
        />
      ) : null}

      {visible && visible.length > 0 ? (
        <div className={`${tableWrap} ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <table className={`${tableCls} min-w-[40rem]`}>
            <caption className="sr-only">รายวิชา</caption>
            <thead className={theadCls}>
              <tr>
                <th scope="col" className={thCls}>รหัสวิชา</th>
                <th scope="col" className={thCls}>ชื่อวิชา</th>
                <th scope="col" className={thCls}>สถานะ</th>
                <th scope="col" className={thCls}>จัดการ</th>
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {visible.map((s) => (
                <tr key={s.id}>
                  <td data-label="รหัสวิชา" className={tdCls}>{s.code}</td>
                  <td data-label="ชื่อวิชา" className={tdCls}>{s.name}</td>
                  <td data-label="สถานะ" className={tdCls}>
                    <Badge tone={s.is_active ? "success" : "neutral"}>{s.is_active ? "ใช้งาน" : "ปิดใช้งาน"}</Badge>
                  </td>
                  <td data-label="จัดการ" className={tdCls}>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" size="sm" disabled={busy} onClick={() => setEditing(s)}>
                        แก้ไข
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy}
                        onClick={() =>
                          run(
                            () => api(`/api/admin/subjects/${s.id}`, { method: "PATCH", body: { code: s.code, name: s.name, is_active: !s.is_active } }),
                            s.is_active ? "ปิดใช้งานรายวิชาแล้ว" : "เปิดใช้งานรายวิชาแล้ว",
                          )
                        }
                      >
                        {s.is_active ? "ปิดใช้งาน" : "เปิดใช้งาน"}
                      </Button>
                      <Button variant="dangerOutline" size="sm" disabled={busy} onClick={() => setDeleting(s)}>
                        ลบ
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        tone="danger"
        title="ลบรายวิชา"
        message={`ต้องการลบรายวิชา ${deleting?.code ?? ""} ${deleting?.name ?? ""} หรือไม่ หากรายวิชานี้ถูกใช้งานอยู่จะลบไม่ได้ และการลบไม่สามารถย้อนกลับได้`}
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
    <Card title={`แก้ไขรายวิชา ${subject.code}`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ code: code.trim(), name: name.trim(), is_active: active });
        }}
        className="grid gap-3 sm:grid-cols-3"
        aria-label="แก้ไขรายวิชา"
      >
        <TextField
          id="se-code"
          label="รหัสวิชา"
          required
          maxLength={20}
          pattern="[A-Za-z0-9_\-]{1,20}"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <TextField id="se-name" label="ชื่อวิชา" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="flex items-center sm:pt-6">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="size-5 accent-brand-700"
            />
            ใช้งาน
          </label>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-3">
          <Button type="submit" busy={busy}>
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
