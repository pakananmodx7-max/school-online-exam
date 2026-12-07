"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { EXAM_STATUS, formatDateTime } from "@/lib/exams/labels";
import type { ExamListItem, ExamStatus } from "@/lib/exams/types";
import { LinkButton } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/layout";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { ExamStatusBadge } from "./status-badge";

type Loaded = { key: number; items?: ExamListItem[]; error?: string };
type Filter = "all" | ExamStatus;

const FILTERS: Filter[] = ["all", "draft", "pending_approval", "returned", "approved", "closed"];

export function ExamsList() {
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<{ items: ExamListItem[] }>("/api/teacher/exams");
      if (cancelled) return;
      setLoaded(r.ok ? { key: reload, items: r.data.items } : { key: reload, error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const loading = loaded?.key !== reload;
  const items = loaded?.items?.filter((e) => e.status !== "archived");
  const showCreator = items?.some((e) => !e.is_mine) ?? false;
  const needle = search.trim().toLowerCase();
  const visible = items?.filter(
    (e) =>
      (filter === "all" || e.status === filter) &&
      (!needle ||
        e.title.toLowerCase().includes(needle) ||
        (e.subject && `${e.subject.code} ${e.subject.name}`.toLowerCase().includes(needle))),
  );
  const countOf = (f: Filter) => (items ? items.filter((e) => f === "all" || e.status === f).length : 0);

  const create = (
    <LinkButton href="/teacher/exams/new" icon="plus">
      สร้างข้อสอบใหม่
    </LinkButton>
  );

  return (
    <div className="space-y-4">
      <PageHeader title="ข้อสอบของฉัน" description="สร้าง แก้ไข และส่งข้อสอบให้ฝ่ายวิชาการอนุมัติ" actions={create} />

      {loading && !items ? <LoadingState /> : null}
      {!loading && loaded?.error ? <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} /> : null}
      {!loading && items?.length === 0 ? (
        <EmptyState
          icon="clipboard"
          title="ยังไม่มีข้อสอบ"
          description="กดปุ่ม “สร้างข้อสอบใหม่” ด้านบน แล้วเลือกข้อสอบจากคลัง หรือนำเข้าจากไฟล์ Word"
        />
      ) : null}

      {items && items.length > 0 ? (
        <>
          <div className="space-y-3">
            <TextField
              id="exam-search"
              label="ค้นหาข้อสอบ (ชื่อข้อสอบหรือรายวิชา)"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="sm:max-w-sm"
            />
            <div role="group" aria-label="กรองตามสถานะ" className="flex flex-wrap gap-2">
              {FILTERS.map((f) => {
                const active = filter === f;
                return (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(f)}
                    className={`min-h-9 rounded-full border px-3 text-sm font-medium ${
                      active ? "border-brand-700 bg-brand-700 text-white" : "border-slate-300 bg-surface text-ink hover:bg-slate-50"
                    }`}
                  >
                    {f === "all" ? "ทั้งหมด" : EXAM_STATUS[f].label} ({countOf(f)})
                  </button>
                );
              })}
            </div>
          </div>

          {visible && visible.length === 0 ? (
            <EmptyState icon="search" title="ไม่พบข้อสอบที่ตรงกับตัวกรอง" description="ลองเปลี่ยนสถานะหรือคำค้นหา" />
          ) : (
            <div className={tableWrap}>
              <table className={tableCls}>
                <thead className={theadCls}>
                  <tr>
                    <th className={thCls}>ชื่อข้อสอบ</th>
                    <th className={thCls}>รายวิชา</th>
                    {showCreator ? <th className={thCls}>ผู้สร้าง</th> : null}
                    <th className={thCls}>ห้องเรียน</th>
                    <th className={thCls}>กำหนดสอบ</th>
                    <th className={thCls}>จำนวนข้อ</th>
                    <th className={thCls}>สถานะ</th>
                    <th className={thCls}>
                      <span className="sr-only">ดำเนินการ</span>
                    </th>
                  </tr>
                </thead>
                <tbody className={tbodyCls}>
                  {visible?.map((e) => {
                    const editable = e.status === "draft" || e.status === "returned";
                    return (
                      <tr key={e.id}>
                        <td data-label="ชื่อข้อสอบ" className={`${tdCls} min-w-0 break-words font-medium`}>
                          {e.title}
                        </td>
                        <td data-label="รายวิชา" className={`${tdCls} min-w-0 break-words`}>
                          {e.subject ? `${e.subject.code} ${e.subject.name}` : "—"}
                        </td>
                        {showCreator ? (
                          <td data-label="ผู้สร้าง" className={`${tdCls} min-w-0 break-words`}>
                            {e.is_mine ? "ฉัน" : (e.created_by_name ?? "—")}
                          </td>
                        ) : null}
                        <td data-label="ห้องเรียน" className={`${tdCls} min-w-0 break-words`}>
                          {e.classrooms.length ? e.classrooms.join(", ") : "—"}
                        </td>
                        <td data-label="กำหนดสอบ" className={`${tdCls} min-w-0`}>
                          {e.opens_at || e.closes_at ? (
                            <>
                              {formatDateTime(e.opens_at)}
                              <br />– {formatDateTime(e.closes_at)}
                            </>
                          ) : (
                            "ยังไม่กำหนด"
                          )}
                        </td>
                        <td data-label="จำนวนข้อ" className={`${tdCls} tabular-nums`}>
                          {e.item_count}
                        </td>
                        <td data-label="สถานะ" className={`${tdCls} min-w-0`}>
                          <ExamStatusBadge status={e.status} />
                          {e.status === "returned" && e.return_reason ? (
                            <p className="mt-1 whitespace-pre-wrap break-words text-danger-700">เหตุผล: {e.return_reason}</p>
                          ) : null}
                        </td>
                        <td data-label="ดำเนินการ" className={`${tdCls} space-x-2 space-y-2`}>
                          <LinkButton
                            href={`/teacher/exams/${e.id}`}
                            variant={editable ? "primary" : "secondary"}
                            size="sm"
                          >
                            {editable ? "แก้ไข" : "ดูรายละเอียด"}
                          </LinkButton>
                          {e.status === "approved" || e.status === "closed" || e.status === "cancelled" ? (
                            <LinkButton href={`/teacher/exams/${e.id}/monitor`} variant="secondary" size="sm">
                              ควบคุมการสอบ
                            </LinkButton>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
