"use client";

import { useEffect, useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import { AUDIT_CATEGORIES, auditActionLabel } from "@/lib/admin/audit-labels";
import { formatDateTime, fromLocalInput } from "@/lib/exams/labels";
import type { AuditLogItem, AuditLogPage } from "@/lib/reports/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { Card, PageHeader } from "@/components/ui/layout";
import { Alert, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { AuditDetailDialog } from "./audit-detail-dialog";

type Filters = { user: string; action: string; from: string; to: string };
const NONE: Filters = { user: "", action: "", from: "", to: "" };
const PAGE_SIZE = 50;
const ROLE_LABEL: Record<string, string> = { academic_admin: "ฝ่ายวิชาการ", teacher: "ครู", student: "นักเรียน" };

type Loaded = { key: number; items?: AuditLogItem[]; next?: number | null; error?: string };

function queryString(f: Filters, before?: number): string {
  const p = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (f.user.trim()) p.set("user", f.user.trim());
  if (f.action) p.set("action", f.action);
  const from = fromLocalInput(f.from);
  const to = fromLocalInput(f.to);
  if (from) p.set("from", from);
  if (to) p.set("to", to);
  if (before) p.set("before", String(before));
  return p.toString();
}

function Actor({ item }: { item: AuditLogItem }) {
  const role = item.actor_role;
  if (!item.actor_id && !item.actor_name) {
    if (role === "anonymous") return <span>ไม่ได้เข้าสู่ระบบ</span>;
    return <span>ระบบ</span>;
  }
  return (
    <div className="min-w-0 break-words">
      <div>{item.actor_name ?? "—"}</div>
      {item.actor_code ? <div className="text-sm text-ink-muted">{item.actor_code}</div> : null}
      {role && ROLE_LABEL[role] ? <Badge tone="neutral">{ROLE_LABEL[role]}</Badge> : null}
    </div>
  );
}

export function AuditViewer() {
  const [draft, setDraft] = useState<Filters>(NONE);
  const [query, setQuery] = useState<{ key: number; filters: Filters }>({ key: 0, filters: NONE });
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  const [open, setOpen] = useState<AuditLogItem | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<AuditLogPage>(`/api/admin/audit-logs?${queryString(query.filters)}`);
      if (cancelled) return;
      setLoaded(
        r.ok
          ? { key: query.key, items: r.data.items, next: r.data.next_before_id }
          : { key: query.key, error: errorText(r.error) },
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [query]);

  const loading = loaded?.key !== query.key;
  const items = loaded?.key === query.key ? loaded.items : undefined;
  const rangeBad = !!draft.from && !!draft.to && draft.from > draft.to;

  function search(e: FormEvent) {
    e.preventDefault();
    if (rangeBad) return;
    setMore({ busy: false, error: "" });
    setQuery((q) => ({ key: q.key + 1, filters: draft }));
  }
  function clear() {
    setDraft(NONE);
    setMore({ busy: false, error: "" });
    setQuery((q) => ({ key: q.key + 1, filters: NONE }));
  }
  function retry() {
    setQuery((q) => ({ key: q.key + 1, filters: q.filters }));
  }

  async function loadMore() {
    if (more.busy || !loaded?.items || loaded.next == null) return;
    const key = query.key;
    setMore({ busy: true, error: "" });
    const r = await api<AuditLogPage>(`/api/admin/audit-logs?${queryString(query.filters, loaded.next)}`);
    if (key !== query.key) return;
    if (!r.ok) {
      setMore({ busy: false, error: errorText(r.error) });
      return;
    }
    setMore({ busy: false, error: "" });
    setLoaded((l) =>
      l && l.key === key ? { ...l, items: [...(l.items ?? []), ...r.data.items], next: r.data.next_before_id } : l,
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader title="บันทึกการใช้งาน" description="ประวัติเหตุการณ์ของระบบ ดูได้อย่างเดียว ไม่สามารถแก้ไขหรือลบได้" />

      <Card title="ตัวกรอง">
        <form onSubmit={search} aria-label="ตัวกรองบันทึกการใช้งาน" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
          <TextField
            id="audit-user"
            label="ค้นหาผู้ใช้ (ชื่อ รหัส หรืออีเมล)"
            type="search"
            maxLength={100}
            value={draft.user}
            onChange={(e) => setDraft({ ...draft, user: e.target.value })}
            className="lg:col-span-2"
          />
          <SelectField
            id="audit-action"
            label="ประเภทเหตุการณ์"
            value={draft.action}
            onChange={(e) => setDraft({ ...draft, action: e.target.value })}
          >
            <option value="">ทั้งหมด</option>
            {AUDIT_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </SelectField>
          <TextField
            id="audit-from"
            label="ตั้งแต่"
            type="datetime-local"
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
          <TextField
            id="audit-to"
            label="ถึง"
            type="datetime-local"
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
            error={rangeBad ? "วันเวลาสิ้นสุดต้องไม่ก่อนวันเวลาเริ่มต้น" : undefined}
          />
          <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-1">
            <Button type="submit" icon="search" disabled={rangeBad || loading}>
              ค้นหา
            </Button>
            <Button variant="secondary" onClick={clear} disabled={loading}>
              ล้างตัวกรอง
            </Button>
          </div>
        </form>
      </Card>

      {loading ? <LoadingState /> : null}
      {!loading && loaded?.error ? <ErrorState message={loaded.error} onRetry={retry} /> : null}
      {!loading && items?.length === 0 ? (
        <EmptyState icon="search" title="ไม่พบเหตุการณ์ตามเงื่อนไข" description="ลองเปลี่ยนหรือล้างตัวกรอง แล้วค้นหาอีกครั้ง" />
      ) : null}

      {!loading && items && items.length > 0 ? (
        <>
          <p className="text-sm text-ink-muted" role="status">
            แสดง {items.length} รายการ{loaded?.next != null ? " (ยังมีรายการที่เก่ากว่า)" : ""}
          </p>
          <div className={tableWrap}>
            <table className={`${tableCls} min-w-[56rem]`}>
              <caption className="sr-only">บันทึกการใช้งาน เรียงจากใหม่ไปเก่า</caption>
              <thead className={theadCls}>
                <tr>
                  <th scope="col" className={thCls}>เวลา</th>
                  <th scope="col" className={thCls}>ผู้กระทำ</th>
                  <th scope="col" className={thCls}>เหตุการณ์</th>
                  <th scope="col" className={thCls}>เกี่ยวกับ</th>
                  <th scope="col" className={thCls}>รายละเอียด</th>
                  <th scope="col" className={thCls}>ที่อยู่ IP</th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {items.map((it) => (
                  <tr key={it.id}>
                    <td data-label="เวลา" className={tdCls}>{formatDateTime(it.created_at)}</td>
                    <td data-label="ผู้กระทำ" className={tdCls}><Actor item={it} /></td>
                    <td data-label="เหตุการณ์" className={tdCls}>
                      <div className="break-words">{auditActionLabel(it.action)}</div>
                      <div className="break-all font-mono text-xs text-ink-muted">{it.action}</div>
                    </td>
                    <td data-label="เกี่ยวกับ" className={tdCls}>
                      {it.target_name || it.target_code ? (
                        <div className="break-words">
                          <div>{it.target_name ?? ""}</div>
                          {it.target_code ? <div className="text-sm text-ink-muted">{it.target_code}</div> : null}
                        </div>
                      ) : (
                        <span className="break-words">{it.entity_type}</span>
                      )}
                    </td>
                    <td data-label="รายละเอียด" className={tdCls}>
                      <Button variant="secondary" size="sm" onClick={() => setOpen(it)}>
                        ดูรายละเอียด
                      </Button>
                    </td>
                    <td data-label="ที่อยู่ IP" className={`${tdCls} break-all font-mono text-sm`}>{it.ip ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {more.error ? <Alert tone="error">{more.error}</Alert> : null}
          {loaded?.next != null ? (
            <div>
              <Button variant="secondary" onClick={loadMore} busy={more.busy} busyLabel="กำลังโหลด…">
                โหลดเพิ่ม
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      {open ? <AuditDetailDialog key={open.id} item={open} onClose={() => setOpen(null)} /> : null}
    </div>
  );
}
