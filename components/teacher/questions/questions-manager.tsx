"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { formatDateTime, QUESTION_TYPE } from "@/lib/exams/labels";
import type { Lookups, Question, QuestionList, Subject } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SelectField, TextField } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/layout";
import { Alert, EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";
import { correctLetter } from "./draft";
import { QuestionDialog } from "./question-dialog";
import { QuestionEditor } from "./question-editor";

const PAGE_SIZE = 30;
type Loaded = { key: string; data?: QuestionList; error?: string };
type Panel = { mode: "new" } | { mode: "edit" | "view"; question: Question };

export function QuestionsManager() {
  const toast = useToast();
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [lookupError, setLookupError] = useState("");
  const [lookupReload, setLookupReload] = useState(0);
  const [subjectId, setSubjectId] = useState("");
  const [type, setType] = useState("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [mine, setMine] = useState(false);
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<Question | null>(null);
  const [archiving, setArchiving] = useState(false);
  const [actionError, setActionError] = useState("");

  const key = JSON.stringify([subjectId, type, q, mine, archived, page, reload]);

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
      const r = await api<Lookups>("/api/teacher/lookups");
      if (cancelled) return;
      if (r.ok) {
        setSubjects(r.data.subjects);
        setLookupError("");
      } else setLookupError(errorText(r.error));
    })();
    return () => {
      cancelled = true;
    };
  }, [lookupReload]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
      if (subjectId) params.set("subject_id", subjectId);
      if (type) params.set("type", type);
      if (q) params.set("q", q);
      if (mine) params.set("mine", "1");
      if (archived) params.set("archived", "1");
      const r = await api<QuestionList>(`/api/teacher/questions?${params.toString()}`);
      if (cancelled) return;
      setLoaded(r.ok ? { key, data: r.data } : { key, error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [key, subjectId, type, q, mine, archived, page]);

  const loading = loaded?.key !== key;
  const data = loaded?.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;
  const hasFilter = subjectId !== "" || type !== "" || q !== "" || mine || archived;

  function clearFilters() {
    setSubjectId("");
    setType("");
    setSearch("");
    setQ("");
    setMine(false);
    setArchived(false);
    setPage(1);
  }

  async function doArchive() {
    const target = archiveTarget;
    if (!target || archiving) return;
    setArchiving(true);
    setActionError("");
    const r = await api(`/api/teacher/questions/${target.id}`, { method: "DELETE" });
    setArchiving(false);
    setArchiveTarget(null);
    if (!r.ok) {
      setActionError(errorText(r.error));
      return;
    }
    toast.success("เก็บข้อสอบเข้าคลังแล้ว");
    setReload((n) => n + 1);
  }

  async function doRestore(target: Question) {
    setActionError("");
    const r = await api(`/api/teacher/questions/${target.id}/restore`, { method: "POST" });
    if (!r.ok) {
      setActionError(errorText(r.error));
      return;
    }
    toast.success("นำข้อสอบกลับมาใช้แล้ว");
    setReload((n) => n + 1);
  }

  const title =
    panel?.mode === "new" ? "เพิ่มข้อสอบ" : panel?.mode === "edit" ? "แก้ไขข้อสอบ" : panel ? "ดูข้อสอบ" : "";

  return (
    <div className="space-y-4">
      <PageHeader
        title="คลังข้อสอบ"
        description="ข้อสอบทั้งหมดที่ครูในโรงเรียนสร้างไว้ ใช้ซ้ำในการสอบได้หลายครั้ง"
        actions={
          <>
            <Button icon="plus" onClick={() => setPanel({ mode: "new" })}>
              เพิ่มข้อสอบ
            </Button>
            <LinkButton href="/teacher/questions/import" variant="secondary" icon="upload">
              นำเข้าจากข้อความ / Word
            </LinkButton>
          </>
        }
      />

      {lookupError ? <ErrorState message={lookupError} onRetry={() => setLookupReload((n) => n + 1)} /> : null}
      {actionError ? <Alert tone="error">{actionError}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <TextField
          id="qf-q"
          label="ค้นหาในโจทย์"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:col-span-2 lg:col-span-1"
        />
        <SelectField
          id="qf-subject"
          label="รายวิชา"
          value={subjectId}
          onChange={(e) => {
            setSubjectId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">ทั้งหมด</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} {s.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          id="qf-type"
          label="ประเภท"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(1);
          }}
        >
          <option value="">ทั้งหมด</option>
          <option value="mcq">{QUESTION_TYPE.mcq}</option>
          <option value="essay">{QUESTION_TYPE.essay}</option>
        </SelectField>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={mine}
            onChange={(e) => {
              setMine(e.target.checked);
              setPage(1);
            }}
            className="size-5 accent-brand-700"
          />
          เฉพาะของฉัน
        </label>
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={archived}
            onChange={(e) => {
              setArchived(e.target.checked);
              setPage(1);
            }}
            className="size-5 accent-brand-700"
          />
          แสดงที่เก็บเข้าคลัง
        </label>
      </div>

      {loading && !data ? <LoadingState /> : null}
      {!loading && loaded?.error ? <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} /> : null}
      {!loading && data && data.items.length === 0 ? (
        hasFilter ? (
          <EmptyState
            icon="search"
            title="ไม่พบข้อสอบที่ตรงกับเงื่อนไข"
            description="ลองเปลี่ยนคำค้นหา หรือล้างตัวกรองเพื่อดูข้อสอบทั้งหมด"
            action={
              <Button variant="secondary" onClick={clearFilters}>
                ล้างตัวกรอง
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon="clipboard"
            title="ยังไม่มีข้อสอบในคลัง"
            description="เริ่มจากเพิ่มข้อสอบทีละข้อ หรือนำเข้าจากข้อความหรือไฟล์ Word"
            action={
              <Button icon="plus" onClick={() => setPanel({ mode: "new" })}>
                เพิ่มข้อสอบ
              </Button>
            }
          />
        )
      ) : null}

      {data && data.items.length > 0 ? (
        <>
          <div className={`${tableWrap} ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            <table className={`${tableCls} min-w-[56rem]`}>
              <caption className="sr-only">รายการข้อสอบในคลัง</caption>
              <thead className={theadCls}>
                <tr>
                  <th scope="col" className={thCls}>โจทย์</th>
                  <th scope="col" className={thCls}>รายวิชา</th>
                  <th scope="col" className={thCls}>ประเภท</th>
                  <th scope="col" className={thCls}>คะแนน</th>
                  <th scope="col" className={thCls}>ตัวเลือก / เฉลย</th>
                  <th scope="col" className={thCls}>แก้ไขล่าสุด</th>
                  <th scope="col" className={thCls}>จัดการ</th>
                </tr>
              </thead>
              <tbody className={tbodyCls}>
                {data.items.map((item) => (
                  <tr key={item.id} className={item.is_archived ? "bg-slate-50 text-slate-600" : ""}>
                    <td data-label="โจทย์" className={`${tdCls} max-w-md`}>
                      <p className="line-clamp-2 whitespace-pre-wrap break-words">{item.stem}</p>
                      {item.is_archived ? (
                        <span className="mt-1 inline-block">
                          <Badge tone="neutral">เก็บเข้าคลังแล้ว</Badge>
                        </span>
                      ) : null}
                    </td>
                    <td data-label="รายวิชา" className={`${tdCls} break-words`}>
                      {item.subject ? `${item.subject.code} ${item.subject.name}` : "-"}
                    </td>
                    <td data-label="ประเภท" className={tdCls}>
                      <Badge tone={item.type === "mcq" ? "info" : "pending"}>{QUESTION_TYPE[item.type]}</Badge>
                    </td>
                    <td data-label="คะแนน" className={`${tdCls} tabular-nums`}>{item.points}</td>
                    <td data-label="ตัวเลือก / เฉลย" className={tdCls}>
                      {item.type === "mcq" ? (
                        <span>
                          {item.options.length} ตัวเลือก · เฉลย{" "}
                          <strong>{correctLetter(item.options) ?? "ยังไม่ระบุ"}</strong>
                        </span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td data-label="แก้ไขล่าสุด" className={tdCls}>{formatDateTime(item.updated_at)}</td>
                    <td data-label="จัดการ" className={tdCls}>
                      <div className="flex flex-wrap gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setPanel({ mode: "view", question: item })}>
                          ดู
                        </Button>
                        {item.can_edit && !item.is_archived ? (
                          <>
                            <Button variant="secondary" size="sm" onClick={() => setPanel({ mode: "edit", question: item })}>
                              แก้ไข
                            </Button>
                            <Button variant="dangerOutline" size="sm" onClick={() => setArchiveTarget(item)}>
                              เก็บเข้าคลัง
                            </Button>
                          </>
                        ) : null}
                        {item.can_restore ? (
                          <Button variant="secondary" size="sm" onClick={() => void doRestore(item)}>
                            นำกลับมาใช้
                          </Button>
                        ) : null}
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
              หน้า {page} / {totalPages} (ทั้งหมด {data.total.toLocaleString("th-TH")} ข้อ)
            </span>
            <Button variant="secondary" size="sm" disabled={page >= totalPages || loading} onClick={() => setPage(page + 1)}>
              ถัดไป
            </Button>
          </nav>
        </>
      ) : null}

      <QuestionDialog open={panel !== null} title={title} onClose={() => setPanel(null)}>
        {panel ? (
          <QuestionEditor
            key={panel.mode === "new" ? "new" : panel.question.id + panel.mode}
            subjects={subjects}
            initial={panel.mode === "new" ? null : panel.question}
            defaultSubjectId={subjectId || undefined}
            readOnly={panel.mode === "view" || (panel.mode === "edit" && !panel.question.can_edit)}
            onSaved={() => {
              toast.success(panel.mode === "new" ? "เพิ่มข้อสอบแล้ว" : "บันทึกข้อสอบแล้ว");
              setPanel(null);
              setReload((n) => n + 1);
            }}
            onCancel={() => setPanel(null)}
          />
        ) : null}
      </QuestionDialog>

      <ConfirmDialog
        open={archiveTarget !== null}
        title="เก็บข้อสอบเข้าคลัง"
        message="ข้อสอบนี้จะไม่แสดงในรายการปกติและเลือกใส่ในข้อสอบใหม่ไม่ได้ ข้อสอบที่ส่งตรวจหรือมีนักเรียนสอบไปแล้วจะยังเก็บสำเนาของข้อนี้ไว้ ไม่ได้รับผลกระทบ"
        confirmLabel="เก็บเข้าคลัง"
        busy={archiving}
        onConfirm={doArchive}
        onCancel={() => setArchiveTarget(null)}
      />
    </div>
  );
}
