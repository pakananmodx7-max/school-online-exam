"use client";

import { useEffect, useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { QUESTION_TYPE } from "@/lib/exams/labels";
import type { Question, QuestionList, QuestionType, Subject } from "@/lib/exams/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Modal } from "./modal";

const PAGE_SIZE = 10;
type Loaded = { key: string; data?: QuestionList; error?: string };

export function QuestionPickerDialog({
  subjects,
  defaultSubjectId,
  addedIds,
  remaining,
  onAdd,
  onClose,
}: {
  subjects: Subject[];
  defaultSubjectId: string;
  addedIds: Set<string>;
  /** How many more questions the paper can still take. */
  remaining: number;
  onAdd: (questions: Question[]) => void;
  onClose: () => void;
}) {
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [subjectId, setSubjectId] = useState(defaultSubjectId);
  const [type, setType] = useState<"" | QuestionType>("");
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [picked, setPicked] = useState<Map<string, Question>>(new Map());
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setTerm(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const params = new URLSearchParams({ page: String(page), page_size: String(PAGE_SIZE) });
  if (term) params.set("q", term);
  if (subjectId) params.set("subject_id", subjectId);
  if (type) params.set("type", type);
  if (mine) params.set("mine", "1");
  const key = `${params.toString()}#${reload}`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await api<QuestionList>(`/api/teacher/questions?${key.split("#")[0]}`);
      if (cancelled) return;
      setLoaded(r.ok ? { key, data: r.data } : { key, error: errorText(r.error) });
    })();
    return () => {
      cancelled = true;
    };
  }, [key]);

  const loading = loaded?.key !== key;
  const data = loaded?.data;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const overLimit = picked.size > remaining;

  function toggle(q: Question) {
    setPicked((m) => {
      const next = new Map(m);
      if (next.has(q.id)) next.delete(q.id);
      else next.set(q.id, q);
      return next;
    });
  }

  return (
    <Modal
      title="เพิ่มจากคลังข้อสอบ"
      onClose={onClose}
      footer={
        <>
          <span className="mr-auto text-sm text-ink-muted" aria-live="polite">
            เลือกแล้ว {picked.size} ข้อ
            {overLimit ? <span className="text-danger-700"> (เกินจำนวนที่เพิ่มได้ {remaining} ข้อ)</span> : null}
          </span>
          <Button variant="secondary" onClick={onClose}>
            ยกเลิก
          </Button>
          <Button disabled={picked.size === 0 || overLimit} onClick={() => onAdd([...picked.values()])}>
            เพิ่มที่เลือก
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          id="pick-search"
          label="ค้นหาโจทย์"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="sm:col-span-3"
        />
        <SelectField
          id="pick-subject"
          label="รายวิชา"
          value={subjectId}
          onChange={(e) => {
            setSubjectId(e.target.value);
            setPage(1);
          }}
        >
          <option value="">ทุกวิชา</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} {s.name}
            </option>
          ))}
        </SelectField>
        <SelectField
          id="pick-type"
          label="ประเภท"
          value={type}
          onChange={(e) => {
            setType(e.target.value as "" | QuestionType);
            setPage(1);
          }}
        >
          <option value="">ทุกประเภท</option>
          <option value="mcq">{QUESTION_TYPE.mcq}</option>
          <option value="essay">{QUESTION_TYPE.essay}</option>
        </SelectField>
        <label className="flex min-h-11 items-center gap-2 self-end text-sm">
          <input
            type="checkbox"
            className="size-5"
            checked={mine}
            onChange={(e) => {
              setMine(e.target.checked);
              setPage(1);
            }}
          />
          เฉพาะข้อสอบของฉัน
        </label>
      </div>

      <div className="mt-4">
        {loading && !data ? <LoadingState /> : null}
        {!loading && loaded?.error ? <ErrorState message={loaded.error} onRetry={() => setReload((n) => n + 1)} /> : null}
        {!loading && data && data.items.length === 0 ? (
          <EmptyState icon="search" title="ไม่พบข้อสอบในคลัง" description="ลองเปลี่ยนตัวกรอง หรือกด “เขียนข้อสอบใหม่” ในหน้าเลือกข้อสอบ" />
        ) : null}
        {data && data.items.length > 0 ? (
          <ul className={`space-y-2 ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            {data.items.map((q) => {
              const added = addedIds.has(q.id);
              const checked = added || picked.has(q.id);
              return (
                <li key={q.id}>
                  <label
                    className={`flex min-w-0 items-start gap-3 rounded-xl border px-3 py-3 ${
                      added ? "border-line bg-slate-50 text-ink-muted" : checked ? "border-brand-600 bg-brand-50" : "border-line hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="mt-1 size-5 shrink-0"
                      checked={checked}
                      disabled={added}
                      onChange={() => toggle(q)}
                      aria-label={`เลือก ${q.stem.slice(0, 60)}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2 text-sm">
                        <Badge tone={q.type === "mcq" ? "info" : "neutral"}>{QUESTION_TYPE[q.type]}</Badge>
                        <span>{q.points} คะแนน</span>
                        {q.subject ? <span className="text-ink-muted">{q.subject.code}</span> : null}
                        {added ? <Badge tone="success">อยู่ในชุดแล้ว</Badge> : null}
                      </span>
                      <span className="mt-1 line-clamp-3 block whitespace-pre-wrap break-words">{q.stem}</span>
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        ) : null}
        {data && data.total > data.page_size ? (
          <nav aria-label="เปลี่ยนหน้า" className="mt-4 flex items-center justify-between gap-2">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
              ก่อนหน้า
            </Button>
            <span className="text-sm text-ink-muted">
              หน้า {page} / {pages} ({data.total} ข้อ)
            </span>
            <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>
              ถัดไป
            </Button>
          </nav>
        ) : null}
      </div>
    </Modal>
  );
}
