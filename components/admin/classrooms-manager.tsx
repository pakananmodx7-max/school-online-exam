"use client";

import { Fragment, useEffect, useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TextField } from "@/components/ui/field";
import { Card, PageHeader } from "@/components/ui/layout";
import { Alert, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { SeatNumbersDialog } from "./seat-numbers-dialog";

type Classroom = { id: string; name: string; grade_level: string; academic_year: number; student_count: number };
type Loaded = { key: number; items?: Classroom[]; error?: string };
type Body = { name: string; grade_level: string; academic_year: number };

const currentYear = () => new Date().getFullYear() + 543;

export function ClassroomsManager() {
  const toast = useToast();
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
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
  const items = loaded?.items;
  const needle = search.trim().toLowerCase();
  const visible = items?.filter(
    (c) => !needle || c.name.toLowerCase().includes(needle) || c.grade_level.toLowerCase().includes(needle),
  );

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

  return (
    <div className="space-y-4">
      <PageHeader title="ห้องเรียน" description="เพิ่มห้องเรียน ดูรายชื่อนักเรียน และจัดการข้อมูลห้องเรียนในแต่ละปีการศึกษา" />

      <ClassroomForm
        key="new"
        title="เพิ่มห้องเรียน"
        idPrefix="c-new"
        submitLabel="เพิ่มห้องเรียน"
        busy={busy}
        resetOnSave
        onSave={(body) => run(() => api("/api/admin/classrooms", { body }), "เพิ่มห้องเรียนแล้ว")}
      />

      {error ? <Alert tone="error">{error}</Alert> : null}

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

      {items && items.length > 0 ? (
        <TextField
          id="classroom-search"
          label="ค้นหาห้องเรียน (ชื่อห้องหรือระดับชั้น)"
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
          icon="classroom"
          title="ยังไม่มีห้องเรียน"
          description="เพิ่มห้องเรียนแรกได้จากแบบฟอร์มด้านบน เช่น ชื่อห้อง ม.1/1 ระดับชั้น ม.1 แล้วจึงเพิ่มนักเรียนเข้าห้อง"
        />
      ) : null}
      {visible && items && items.length > 0 && visible.length === 0 ? (
        <EmptyState
          icon="search"
          title="ไม่พบห้องเรียนที่ค้นหา"
          description="ลองค้นหาด้วยชื่อห้องหรือระดับชั้นอื่น"
          action={
            <Button variant="secondary" onClick={() => setSearch("")}>
              ล้างการค้นหา
            </Button>
          }
        />
      ) : null}

      {visible && visible.length > 0 ? (
        <div className={`${tableWrap} ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <table className={`${tableCls} min-w-[44rem]`}>
            <caption className="sr-only">ห้องเรียน</caption>
            <thead className={theadCls}>
              <tr>
                <th scope="col" className={thCls}>ชื่อห้อง</th>
                <th scope="col" className={thCls}>ระดับชั้น</th>
                <th scope="col" className={thCls}>ปีการศึกษา</th>
                <th scope="col" className={thCls}>จำนวนนักเรียน</th>
                <th scope="col" className={thCls}>จัดการ</th>
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {visible.map((c) => (
                <Fragment key={c.id}>
                  <tr>
                    <td data-label="ชื่อห้อง" className={tdCls}>{c.name}</td>
                    <td data-label="ระดับชั้น" className={tdCls}>{c.grade_level}</td>
                    <td data-label="ปีการศึกษา" className={tdCls}>{c.academic_year}</td>
                    <td data-label="จำนวนนักเรียน" className={tdCls}>{c.student_count}</td>
                    <td data-label="จัดการ" className={tdCls}>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          aria-expanded={expanded === c.id}
                          onClick={() => setExpanded(expanded === c.id ? null : c.id)}
                        >
                          {expanded === c.id ? "ซ่อนรายชื่อ" : "ดูรายชื่อ"}
                        </Button>
                        <Button variant="secondary" size="sm" disabled={busy} onClick={() => setEditing(c)}>
                          แก้ไข
                        </Button>
                        <Button variant="dangerOutline" size="sm" disabled={busy} onClick={() => setDeleting(c)}>
                          ลบ
                        </Button>
                      </div>
                    </td>
                  </tr>
                  {expanded === c.id ? (
                    <tr>
                      <td colSpan={5} className="bg-slate-50 px-4 py-3">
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

      <ConfirmDialog
        open={deleting !== null}
        tone="danger"
        title="ลบห้องเรียน"
        message={`ต้องการลบห้องเรียน ${deleting?.name ?? ""} หรือไม่ การลบจะนำนักเรียนทั้งหมดออกจากห้องนี้ (ไม่ลบบัญชีนักเรียน) และไม่สามารถย้อนกลับได้`}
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
    <Card title={title}>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label={title}>
        <TextField
          id={`${idPrefix}-name`}
          label="ชื่อห้อง (เช่น ม.1/1)"
          required
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          id={`${idPrefix}-grade`}
          label="ระดับชั้น (เช่น ม.1)"
          required
          maxLength={20}
          value={grade}
          onChange={(e) => setGrade(e.target.value)}
        />
        <TextField
          id={`${idPrefix}-year`}
          label="ปีการศึกษา (พ.ศ.)"
          type="number"
          required
          min={2000}
          max={2700}
          step={1}
          value={year}
          onChange={(e) => setYear(e.target.value)}
        />
        <div className="flex flex-wrap items-start gap-2 sm:col-span-3 lg:col-span-1 lg:pt-6">
          <Button type="submit" icon={onCancel ? undefined : "plus"} busy={busy}>
            {submitLabel}
          </Button>
          {onCancel ? (
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              ยกเลิก
            </Button>
          ) : null}
        </div>
      </form>
    </Card>
  );
}

type Member = { id: string; full_name: string; student_code: string | null; is_active: boolean; seat_no: number | null };
type MembersLoaded = { key: number; items?: Member[]; error?: string };

function Members({ classroom, onChanged }: { classroom: Classroom; onChanged: () => void }) {
  const toast = useToast();
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<MembersLoaded | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<Member | null>(null);
  const [seating, setSeating] = useState(false);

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
    toast.success("นำนักเรียนออกจากห้องแล้ว");
    setReload((n) => n + 1);
    onChanged();
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">รายชื่อนักเรียนในห้อง {classroom.name}</h3>
        {loaded?.items && loaded.items.length > 0 ? (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => setSeating(true)}>
            กำหนดเลขที่
          </Button>
        ) : null}
      </div>
      {loading && !loaded?.items ? <LoadingState label="กำลังโหลดรายชื่อนักเรียน…" /> : null}
      {!loading && loaded?.error ? (
        <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} />
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {!loading && loaded?.items?.length === 0 ? (
        <EmptyState
          icon="users"
          title="ยังไม่มีนักเรียนในห้องนี้"
          description="เพิ่มนักเรียนเข้าห้องได้ที่หน้าจัดการผู้ใช้ หรือนำเข้ารายชื่อจากไฟล์ Excel"
        />
      ) : null}
      {loaded?.items && loaded.items.length > 0 ? (
        <div className={tableWrap}>
          <table className={`${tableCls} min-w-[32rem]`}>
            <caption className="sr-only">นักเรียนในห้อง {classroom.name}</caption>
            <thead className={theadCls}>
              <tr>
                <th scope="col" className={thCls}>เลขที่</th>
                <th scope="col" className={thCls}>รหัสนักเรียน</th>
                <th scope="col" className={thCls}>ชื่อ-นามสกุล</th>
                <th scope="col" className={thCls}>สถานะ</th>
                <th scope="col" className={thCls}>จัดการ</th>
              </tr>
            </thead>
            <tbody className={tbodyCls}>
              {loaded.items.map((m) => (
                <tr key={m.id}>
                  <td data-label="เลขที่" className={tdCls}>{m.seat_no ?? "—"}</td>
                  <td data-label="รหัสนักเรียน" className={tdCls}>{m.student_code ?? "-"}</td>
                  <td data-label="ชื่อ-นามสกุล" className={tdCls}>{m.full_name}</td>
                  <td data-label="สถานะ" className={tdCls}>
                    <Badge tone={m.is_active ? "success" : "danger"}>{m.is_active ? "ใช้งาน" : "ระงับ"}</Badge>
                  </td>
                  <td data-label="จัดการ" className={tdCls}>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="dangerOutline" size="sm" disabled={busy} onClick={() => setRemoving(m)}>
                        นำออกจากห้อง
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {seating && loaded?.items ? (
        <SeatNumbersDialog
          classroomId={classroom.id}
          classroomName={classroom.name}
          members={loaded.items}
          onClose={() => setSeating(false)}
          onSaved={() => setReload((n) => n + 1)}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        tone="danger"
        title="นำนักเรียนออกจากห้อง"
        message={`ต้องการนำ ${removing?.full_name ?? ""} ออกจากห้อง ${classroom.name} หรือไม่ บัญชีนักเรียนจะไม่ถูกลบ และสามารถเพิ่มกลับเข้าห้องได้ภายหลัง`}
        confirmLabel="นำออก"
        busy={busy}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}
