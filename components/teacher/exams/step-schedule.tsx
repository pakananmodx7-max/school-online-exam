"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/client/api";
import { fromLocalInput, toLocalInput } from "@/lib/exams/labels";
import type { ClassroomOption, ExamDetail } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Card } from "@/components/ui/layout";
import { Alert, EmptyState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
import { examInput } from "./exam-input";
import { scheduleProblem } from "./readiness";

export function StepSchedule({
  exam,
  classrooms,
  onSaved,
  onDirty,
}: {
  exam: ExamDetail;
  classrooms: ClassroomOption[];
  onSaved: () => Promise<void>;
  onDirty: (dirty: boolean) => void;
}) {
  const toast = useToast();
  const initial = {
    ids: exam.classrooms.map((c) => c.id).sort(),
    opens: toLocalInput(exam.opens_at),
    closes: toLocalInput(exam.closes_at),
    duration: exam.duration_minutes ? String(exam.duration_minutes) : "",
    shuffleQ: exam.shuffle_questions,
    shuffleO: exam.shuffle_options,
    visibility: exam.result_visibility,
    release: toLocalInput(exam.results_release_at),
  };
  const [ids, setIds] = useState<string[]>(initial.ids);
  const [opens, setOpens] = useState(initial.opens);
  const [closes, setCloses] = useState(initial.closes);
  const [duration, setDuration] = useState(initial.duration);
  const [shuffleQ, setShuffleQ] = useState(initial.shuffleQ);
  const [shuffleO, setShuffleO] = useState(initial.shuffleO);
  const [visibility, setVisibility] = useState(initial.visibility);
  const [release, setRelease] = useState(initial.release);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const dirtyCheck = (v: Partial<typeof initial>) => {
    const cur = { ids, opens, closes, duration, shuffleQ, shuffleO, visibility, release, ...v };
    onDirty(
      [...cur.ids].sort().join(",") !== initial.ids.join(",") ||
        cur.opens !== initial.opens ||
        cur.closes !== initial.closes ||
        cur.duration !== initial.duration ||
        cur.shuffleQ !== initial.shuffleQ ||
        cur.shuffleO !== initial.shuffleO ||
        cur.visibility !== initial.visibility ||
        cur.release !== initial.release,
    );
  };

  const needle = search.trim().toLowerCase();
  const shown = classrooms.filter((c) => !needle || `${c.name} ${c.grade_level}`.toLowerCase().includes(needle));
  const selectedGone = exam.classrooms.filter((c) => !classrooms.some((x) => x.id === c.id));

  async function save() {
    if (busy) return;
    const mins = duration ? Number(duration) : null;
    const problem =
      opens || closes || mins
        ? scheduleProblem(fromLocalInput(opens), fromLocalInput(closes), mins, Date.now())
        : null;
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    const patch = await api(`/api/teacher/exams/${exam.id}`, {
      method: "PATCH",
      body: examInput(exam, {
        opens_at: fromLocalInput(opens),
        closes_at: fromLocalInput(closes),
        duration_minutes: mins,
        shuffle_questions: shuffleQ,
        shuffle_options: shuffleO,
        result_visibility: visibility,
        results_release_at: fromLocalInput(release),
      }),
    });
    if (!patch.ok) {
      setBusy(false);
      setError(errorText(patch.error));
      return;
    }
    const put = await api(`/api/teacher/exams/${exam.id}/classrooms`, { method: "PUT", body: { classroom_ids: ids } });
    if (!put.ok) {
      setBusy(false);
      setError(errorText(put.error));
      return;
    }
    toast.success("บันทึกห้องเรียนและเวลาแล้ว");
    onDirty(false);
    await onSaved();
    setBusy(false);
  }

  return (
    <div className="space-y-4">
      <Card title="ห้องเรียนที่จะสอบ" description={`เลือกแล้ว ${ids.length} ห้อง`}>
        {classrooms.length === 0 ? (
          <EmptyState icon="classroom" title="ยังไม่มีห้องเรียนในระบบ" description="กรุณาแจ้งฝ่ายวิชาการให้เพิ่มห้องเรียนก่อน" />
        ) : (
          <>
            <TextField
              id="classroom-search"
              label="ค้นหาห้องเรียน"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="sm:max-w-sm"
            />
            <fieldset className="mt-3">
              <legend className="sr-only">ห้องเรียน</legend>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {shown.map((c) => (
                  <li key={c.id}>
                    <label className="flex min-h-11 min-w-0 items-center gap-3 rounded-lg border border-line px-3 py-2 hover:bg-slate-50">
                      <input
                        type="checkbox"
                        className="size-5 shrink-0"
                        checked={ids.includes(c.id)}
                        onChange={(e) => {
                          const next = e.target.checked ? [...ids, c.id] : ids.filter((x) => x !== c.id);
                          setIds(next);
                          dirtyCheck({ ids: next });
                        }}
                      />
                      <span className="min-w-0 break-words">
                        {c.name}
                        <span className="block text-sm text-ink-muted">นักเรียน {c.student_count} คน</span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              {shown.length === 0 ? <p className="mt-2 text-sm text-ink-muted">ไม่พบห้องเรียนที่ค้นหา</p> : null}
            </fieldset>
            {selectedGone.length ? (
              <p className="mt-2 text-sm text-ink-muted">ห้องที่เลือกไว้แต่ไม่อยู่ในรายการ: {selectedGone.map((c) => c.name).join(", ")}</p>
            ) : null}
          </>
        )}
      </Card>

      <Card title="เวลาสอบ" description="กรอกเวลาเป็นเวลาประเทศไทย (UTC+7)">
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField
            id="exam-opens"
            label="เวลาเปิดสอบ"
            type="datetime-local"
            hint="เวลาไทย"
            value={opens}
            onChange={(e) => {
              setOpens(e.target.value);
              dirtyCheck({ opens: e.target.value });
            }}
          />
          <TextField
            id="exam-closes"
            label="เวลาปิดสอบ"
            type="datetime-local"
            hint="เวลาไทย"
            value={closes}
            onChange={(e) => {
              setCloses(e.target.value);
              dirtyCheck({ closes: e.target.value });
            }}
          />
          <TextField
            id="exam-duration"
            label="เวลาทำข้อสอบ (นาที)"
            type="number"
            min={1}
            max={600}
            step={1}
            inputMode="numeric"
            hint="นักเรียนแต่ละคนมีเวลาทำเท่านี้หลังกดเริ่มสอบ"
            value={duration}
            onChange={(e) => {
              setDuration(e.target.value);
              dirtyCheck({ duration: e.target.value });
            }}
          />
        </div>
      </Card>

      <Card title="การสลับลำดับ">
        <div className="space-y-2">
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="size-5"
              checked={shuffleQ}
              onChange={(e) => {
                setShuffleQ(e.target.checked);
                dirtyCheck({ shuffleQ: e.target.checked });
              }}
            />
            สลับลำดับข้อสอบของนักเรียนแต่ละคน
          </label>
          <label className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              className="size-5"
              checked={shuffleO}
              onChange={(e) => {
                setShuffleO(e.target.checked);
                dirtyCheck({ shuffleO: e.target.checked });
              }}
            />
            สลับลำดับตัวเลือกของข้อปรนัย
          </label>
        </div>
      </Card>

      <Card title="การแสดงผลคะแนนให้นักเรียน">
        <fieldset>
          <legend className="text-sm font-medium">แสดงผลคะแนน</legend>
          {(
            [
              ["total", "คะแนนรวมเท่านั้น"],
              ["per_item", "คะแนนรวมและคะแนนรายข้อ (ไม่แสดงเฉลย)"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex min-h-11 items-center gap-3">
              <input
                type="radio"
                name="result_visibility"
                className="size-5"
                checked={visibility === value}
                onChange={() => {
                  setVisibility(value);
                  dirtyCheck({ visibility: value });
                }}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <TextField
          id="exam-release"
          label="เวลาประกาศผล (ไม่บังคับ)"
          type="datetime-local"
          hint="นักเรียนจะยังไม่เห็นผลจนกว่าจะถึงเวลานี้ หากเว้นว่าง ผลจะแสดงเมื่อครู/ฝ่ายวิชาการประกาศ"
          value={release}
          onChange={(e) => {
            setRelease(e.target.value);
            dirtyCheck({ release: e.target.value });
          }}
          className="mt-3 sm:max-w-sm"
        />
        <p className="mt-3 text-sm text-ink-muted">
          ข้อสอบที่มีข้ออัตนัยจะแสดงคะแนนว่า “ยังไม่ใช่คะแนนสุดท้าย” จนกว่าจะตรวจข้ออัตนัยครบ
        </p>
      </Card>

      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button onClick={save} busy={busy} busyLabel="กำลังบันทึก…">
        บันทึกและไปต่อ
      </Button>
    </div>
  );
}
