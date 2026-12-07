"use client";

import { useState } from "react";
import { api, errorText } from "@/lib/client/api";
import type { ImportPreview, Subject } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { Card } from "@/components/ui/layout";
import { Alert } from "@/components/ui/states";
import { inputCls, labelCls } from "@/components/ui/styles";

const MAX_BYTES = 5 * 1024 * 1024;

/** A format hint only: it shows how to write questions, it is not data. */
const FORMAT_EXAMPLE = `1. เมืองหลวงของประเทศไทยคือเมืองใด
ก. เชียงใหม่
ข. กรุงเทพมหานคร
ค. ขอนแก่น
ง. ภูเก็ต
เฉลย: ข
คะแนน: 2

2. จงอธิบายความสำคัญของน้ำต่อสิ่งมีชีวิต
แนวคำตอบ: น้ำเป็นส่วนประกอบของเซลล์และช่วยลำเลียงสารอาหาร
เกณฑ์: อธิบายได้ถูกต้อง 2 ประเด็นขึ้นไปได้คะแนนเต็ม
คะแนน: 5
`;

type Tab = "text" | "file";

export function ImportSourceStep({
  subjects,
  subjectId,
  onSubjectChange,
  onParsed,
}: {
  subjects: Subject[];
  subjectId: string;
  onSubjectChange: (id: string) => void;
  onParsed: (preview: ImportPreview) => void;
}) {
  const [tab, setTab] = useState<Tab>("text");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function onFile(f: File | null) {
    setError("");
    if (f && f.size > MAX_BYTES) {
      setError("ไฟล์ใหญ่เกิน 5 MB");
      setFile(null);
      setFileKey((k) => k + 1);
      return;
    }
    if (f && !f.name.toLowerCase().endsWith(".docx")) {
      setError(
        f.name.toLowerCase().endsWith(".doc")
          ? "ไฟล์ .doc รุ่นเก่าอ่านไม่ได้ กรุณาเปิดใน Word แล้วบันทึกเป็น .docx"
          : "รองรับเฉพาะไฟล์ Word (.docx)",
      );
      setFile(null);
      setFileKey((k) => k + 1);
      return;
    }
    setFile(f);
  }

  const canCheck = !!subjectId && (tab === "text" ? text.trim().length > 0 : !!file);

  async function check() {
    if (busy) return;
    setError("");
    if (!subjectId) {
      setError("กรุณาเลือกรายวิชาก่อน");
      return;
    }
    setBusy(true);
    let r;
    if (tab === "text") r = await api<ImportPreview>("/api/teacher/questions/import/parse", { body: { text } });
    else {
      const form = new FormData();
      if (file) form.append("file", file);
      r = await api<ImportPreview>("/api/teacher/questions/import/parse", { form });
    }
    setBusy(false);
    if (!r.ok) {
      setError(errorText(r.error));
      return;
    }
    onParsed(r.data);
  }

  const tabCls = (active: boolean) =>
    `min-h-11 rounded-t-lg border-b-2 px-4 text-base font-medium ${
      active ? "border-brand-700 text-brand-800" : "border-transparent text-ink-muted hover:text-ink"
    }`;

  return (
    <Card title="ขั้นตอนที่ 1: เลือกวิธีนำเข้า" description="ขั้นตอนนี้ยังไม่บันทึกข้อสอบใดๆ ระบบแค่อ่านและแสดงให้ตรวจสอบก่อน">
      <div className="space-y-4">
        <SelectField
          id="imp-subject"
          label="รายวิชา"
          value={subjectId}
          required
          hint="ข้อสอบที่นำเข้าทั้งหมดจะอยู่ในรายวิชานี้"
          onChange={(e) => onSubjectChange(e.target.value)}
        >
          <option value="">เลือกรายวิชา</option>
          {subjects.map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} {s.name}
            </option>
          ))}
        </SelectField>

        <div role="tablist" aria-label="วิธีนำเข้า" className="flex flex-wrap gap-1 border-b border-line">
          <button type="button" role="tab" id="tab-text" aria-selected={tab === "text"} aria-controls="panel-text" className={tabCls(tab === "text")} onClick={() => setTab("text")}>
            วางข้อความ
          </button>
          <button type="button" role="tab" id="tab-file" aria-selected={tab === "file"} aria-controls="panel-file" className={tabCls(tab === "file")} onClick={() => setTab("file")}>
            อัปโหลดไฟล์ Word (.docx)
          </button>
        </div>

        {tab === "text" ? (
          <div role="tabpanel" id="panel-text" aria-labelledby="tab-text" className="space-y-3">
            <div>
              <label htmlFor="imp-text" className={labelCls}>
                ข้อความข้อสอบ
              </label>
              <textarea
                id="imp-text"
                rows={14}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className={`${inputCls} py-2 font-mono text-sm`}
              />
            </div>
            <details className="rounded-lg border border-line bg-slate-50 p-3">
              <summary className="min-h-9 cursor-pointer text-sm font-medium">ตัวอย่างรูปแบบ</summary>
              <div className="mt-2 space-y-2 text-sm text-ink-muted">
                <p>
                  ขึ้นต้นข้อด้วยเลขข้อ ตัวเลือกใช้ ก ข ค ง ระบุเฉลยด้วย “เฉลย: ข” และคะแนนด้วย “คะแนน: 2” ข้อที่ไม่มีตัวเลือกจะเป็นข้ออัตนัย ใส่ “แนวคำตอบ:” ได้
                </p>
                <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-surface p-3 text-ink">{FORMAT_EXAMPLE}</pre>
                <Button variant="secondary" size="sm" onClick={() => setText(FORMAT_EXAMPLE)}>
                  ใส่ตัวอย่าง
                </Button>
              </div>
            </details>
          </div>
        ) : (
          <div role="tabpanel" id="panel-file" aria-labelledby="tab-file" className="space-y-3">
            <div>
              <label htmlFor="imp-file" className={labelCls}>
                ไฟล์ Word (.docx ไม่เกิน 5 MB)
              </label>
              <input
                key={fileKey}
                id="imp-file"
                type="file"
                accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => onFile(e.target.files?.[0] ?? null)}
                className={inputCls}
              />
            </div>
            <Alert tone="pending">
              ระบบอ่านได้เฉพาะข้อความ รูปภาพและสมการจะนำเข้าไม่ได้ ระบบจะใส่เครื่องหมายไว้ตรงตำแหน่งนั้นเพื่อให้แก้ไขในขั้นตอนถัดไป ไฟล์ .doc รุ่นเก่าต้องบันทึกเป็น .docx ก่อน
            </Alert>
          </div>
        )}

        {error ? <Alert tone="error">{error}</Alert> : null}

        <Button icon="check" onClick={check} busy={busy} busyLabel="กำลังตรวจสอบ…" disabled={!canCheck}>
          ตรวจสอบข้อสอบ
        </Button>
      </div>
    </Card>
  );
}
