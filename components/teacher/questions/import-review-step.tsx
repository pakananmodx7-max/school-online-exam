"use client";

import { useState } from "react";
import type { ImportPreview } from "@/lib/exams/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/layout";
import { Alert, EmptyState } from "@/components/ui/states";
import type { Draft } from "./draft";
import { ImportCardView } from "./import-card";
import { cardErrors, MAX_PER_REQUEST, type ImportCard } from "./import-types";

function Tile({ label, value, tone }: { label: string; value: number; tone: "neutral" | "success" | "danger" }) {
  const cls = {
    neutral: "border-line bg-surface",
    success: "border-success-200 bg-success-50 text-success-800",
    danger: "border-danger-200 bg-danger-50 text-danger-800",
  }[tone];
  return (
    <div className={`rounded-xl border p-4 ${cls}`}>
      <dt className="text-sm">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value.toLocaleString("th-TH")}</dd>
    </div>
  );
}

export function ImportReviewStep({
  preview,
  cards,
  examId,
  commitError,
  committing,
  onChange,
  onRemove,
  onRestore,
  onBack,
  onSave,
}: {
  preview: ImportPreview;
  cards: ImportCard[];
  examId: string | null;
  commitError: string;
  committing: boolean;
  onChange: (uid: number, draft: Draft) => void;
  onRemove: (uid: number) => void;
  onRestore: (uid: number) => void;
  onBack: () => void;
  onSave: () => void;
}) {
  const [onlyBad, setOnlyBad] = useState(false);
  const { source, summary, unparsed } = preview;

  const active = cards.filter((c) => !c.removed);
  const bad = active.filter((c) => cardErrors(c).length > 0);
  const ready = active.length - bad.length;
  const tooMany = active.length > MAX_PER_REQUEST;
  const visible = onlyBad ? cards.filter((c) => !c.removed && cardErrors(c).length > 0) : cards;

  let blocker = "";
  if (active.length === 0) blocker = "ไม่มีข้อสอบที่จะบันทึก";
  else if (bad.length > 0) blocker = `ยังมี ${bad.length} ข้อที่ต้องแก้ไข`;
  else if (tooMany) blocker = `บันทึกได้ครั้งละไม่เกิน ${MAX_PER_REQUEST} ข้อ ตอนนี้มี ${active.length} ข้อ กรุณาลบบางข้อออก แล้วนำเข้าส่วนที่เหลือในครั้งถัดไป`;

  return (
    <div className="space-y-4">
      <Card title="ขั้นตอนที่ 2: ตรวจสอบก่อนบันทึก" description="ข้อสอบยังไม่ถูกบันทึก ตรวจและแก้ไขได้ในหน้านี้ แล้วกดบันทึกเมื่อพร้อม">
        <dl className="grid gap-3 sm:grid-cols-3">
          <Tile label="พบทั้งหมด (ข้อ)" value={active.length} tone="neutral" />
          <Tile label="พร้อมบันทึก (ข้อ)" value={ready} tone="success" />
          <Tile label="ต้องแก้ไข (ข้อ)" value={bad.length} tone={bad.length > 0 ? "danger" : "neutral"} />
        </dl>
        <p className="mt-2 text-sm text-ink-muted">
          พบ {active.length} ข้อ · พร้อมบันทึก {ready} ข้อ · ต้องแก้ไข {bad.length} ข้อ
        </p>
      </Card>

      {source.images > 0 || source.equations > 0 ? (
        <Alert tone="error">
          <p className="font-medium">
            ไฟล์นี้มีรูปภาพ {source.images} รูป และสมการ {source.equations} รายการที่นำเข้าไม่ได้ ระบบใส่เครื่องหมาย [รูปภาพที่นำเข้าไม่ได้] ไว้ในตำแหน่งนั้น กรุณาแก้ไขข้อความแทนหรือลบข้อนั้นออกก่อนบันทึก
          </p>
        </Alert>
      ) : null}
      {source.tables > 0 || source.unlabelled_list_items > 0 ? (
        <Alert tone="pending">
          <p>
            ไฟล์นี้มี
            {source.tables > 0 ? ` ตาราง ${source.tables} ตาราง` : ""}
            {source.unlabelled_list_items > 0 ? ` รายการที่ใช้เลขหรือสัญลักษณ์นำหน้าแบบพิเศษ ${source.unlabelled_list_items} รายการ` : ""}
            {" "}ระบบแปลงเป็นข้อความธรรมดาแล้ว รูปแบบตารางหรือลำดับเลขอาจเปลี่ยนไป กรุณาตรวจสอบทุกข้อให้ละเอียด
          </p>
        </Alert>
      ) : null}
      {summary.missing_numbers.length > 0 ? (
        <Alert tone="pending">
          ไม่พบข้อที่ {summary.missing_numbers.join(", ")} ข้อเหล่านี้อาจไม่ได้ถูกอ่านเข้ามา กรุณาตรวจสอบต้นฉบับ
        </Alert>
      ) : null}
      {unparsed.length > 0 ? (
        <Alert tone="pending">
          <p className="font-medium">บรรทัดที่ระบบไม่ได้นำเข้า ({unparsed.length} บรรทัด)</p>
          <ul className="mt-1 max-h-60 list-disc space-y-1 overflow-y-auto pl-5">
            {unparsed.map((u) => (
              <li key={`${u.line}-${u.text}`} className="whitespace-pre-wrap break-words">
                บรรทัดที่ {u.line}: {u.text}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {cards.length === 0 ? (
        <EmptyState
          icon="search"
          title="ไม่พบข้อสอบในข้อความนี้"
          description="ตรวจสอบว่าแต่ละข้อขึ้นต้นด้วยเลขข้อ เช่น “1.” แล้วกลับไปลองใหม่"
          action={
            <Button variant="secondary" onClick={onBack}>
              กลับไปแก้ไขข้อความ
            </Button>
          }
        />
      ) : (
        <>
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={onlyBad}
              onChange={(e) => setOnlyBad(e.target.checked)}
              className="size-5 accent-brand-700"
            />
            แสดงเฉพาะข้อที่ต้องแก้ไข
          </label>
          {onlyBad && visible.length === 0 ? <Alert tone="success">ไม่มีข้อที่ต้องแก้ไขแล้ว</Alert> : null}
          <div className="space-y-4">
            {visible.map((card) => (
              <ImportCardView key={card.uid} card={card} onChange={onChange} onRemove={onRemove} onRestore={onRestore} />
            ))}
          </div>
        </>
      )}

      {commitError ? <Alert tone="error">{commitError} (ข้อมูลที่แก้ไขไว้ยังอยู่ครบ สามารถกดบันทึกใหม่ได้)</Alert> : null}
      {examId ? <p className="text-sm text-ink-muted">ข้อสอบที่บันทึกจะถูกเพิ่มต่อท้ายในข้อสอบที่คุณกำลังจัดทำด้วย</p> : null}

      <div className="sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface p-3 shadow-md">
        <Button variant="secondary" onClick={onBack} disabled={committing}>
          ย้อนกลับ
        </Button>
        <Button icon="check" disabled={blocker !== ""} busy={committing} busyLabel="กำลังบันทึก…" onClick={onSave}>
          {`บันทึก ${active.length} ข้อเข้าคลัง`}
        </Button>
        {blocker ? (
          <p role="status" className="min-w-0 flex-1 basis-60 text-sm text-danger-700">
            {blocker}
          </p>
        ) : null}
      </div>
    </div>
  );
}
