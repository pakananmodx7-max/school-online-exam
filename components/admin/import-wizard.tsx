"use client";

import { useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import { Badge } from "@/components/ui/badge";
import { Button, LinkButton } from "@/components/ui/button";
import { TextField } from "@/components/ui/field";
import { Card, PageHeader } from "@/components/ui/layout";
import { Alert } from "@/components/ui/states";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { useToast } from "@/components/ui/toast";

type Row = { student_code: string; full_name: string; classroom: string; grade_level: string; exists: boolean };
type Validation = {
  total_rows: number;
  valid_rows: number;
  errors: { row: number; field: string; message: string }[];
  rows: Row[];
};
type CommitResult = {
  student_code: string;
  status: "created" | "exists" | "error";
  temporary_password?: string;
  message?: string;
};

const BATCH = 50;
const MAX_BYTES = 5 * 1024 * 1024;
const STATUS_LABEL = { created: "สร้างแล้ว", exists: "มีบัญชีแล้ว", error: "ผิดพลาด" } as const;
const STATUS_TONE = { created: "success", exists: "pending", error: "danger" } as const;

function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function ImportWizard() {
  const toast = useToast();
  const [year, setYear] = useState(String(new Date().getFullYear() + 543));
  const [file, setFile] = useState<File | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const [validation, setValidation] = useState<Validation | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [committing, setCommitting] = useState(false);
  const [nextIndex, setNextIndex] = useState(0);
  const [results, setResults] = useState<CommitResult[]>([]);
  const [started, setStarted] = useState(false);
  const [commitError, setCommitError] = useState("");

  const yearNum = Number(year);
  const yearOk = Number.isInteger(yearNum) && yearNum >= 2000 && yearNum <= 2700;
  const rows = validation?.rows ?? [];
  const finished = started && !committing && !commitError && nextIndex >= rows.length;

  function onFile(f: File | null) {
    setError("");
    setValidation(null);
    setResults([]);
    setStarted(false);
    setNextIndex(0);
    setCommitError("");
    if (f && f.size > MAX_BYTES) {
      setError("ไฟล์มีขนาดเกิน 5 MB");
      setFile(null);
      setFileKey((k) => k + 1);
      return;
    }
    if (f && !f.name.toLowerCase().endsWith(".xlsx")) {
      setError("รองรับเฉพาะไฟล์ .xlsx");
      setFile(null);
      setFileKey((k) => k + 1);
      return;
    }
    setFile(f);
  }

  async function validate(e: FormEvent) {
    e.preventDefault();
    if (checking || !file) return;
    if (!yearOk) {
      setError("ปีการศึกษาต้องอยู่ระหว่าง 2000 ถึง 2700");
      return;
    }
    setChecking(true);
    setError("");
    setValidation(null);
    setResults([]);
    setStarted(false);
    setNextIndex(0);
    setCommitError("");
    const form = new FormData();
    form.append("file", file);
    const r = await api<Validation>("/api/admin/users/import/validate", { form });
    setChecking(false);
    if (!r.ok) {
      setError(errorText(r.error));
      return;
    }
    setValidation(r.data);
  }

  async function commit(from: number) {
    if (committing || !validation) return;
    setCommitting(true);
    setStarted(true);
    setCommitError("");
    let acc = from === 0 ? [] : results;
    if (from === 0) setResults([]);
    for (let i = from; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH).map((x) => ({
        student_code: x.student_code,
        full_name: x.full_name,
        classroom: x.classroom,
        grade_level: x.grade_level,
      }));
      const r = await api<{ results: CommitResult[] }>("/api/admin/users/import/commit", {
        body: { academic_year: yearNum, rows: batch },
      });
      if (!r.ok) {
        setNextIndex(i);
        setCommitError(errorText(r.error));
        setCommitting(false);
        return;
      }
      acc = [...acc, ...r.data.results];
      setResults(acc);
      setNextIndex(Math.min(i + BATCH, rows.length));
    }
    setCommitting(false);
    toast.success("นำเข้ารายชื่อเสร็จแล้ว");
  }

  function downloadCsv() {
    const byCode = new Map(rows.map((x) => [x.student_code, x]));
    const lines = [["student_code", "full_name", "classroom", "temporary_password"].map(csvCell).join(",")];
    for (const res of results) {
      if (res.status !== "created" || !res.temporary_password) continue;
      const row = byCode.get(res.student_code);
      lines.push(
        [res.student_code, row?.full_name ?? "", row?.classroom ?? "", res.temporary_password].map(csvCell).join(","),
      );
    }
    const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `student-passwords-${yearNum}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const counts = { created: 0, exists: 0, error: 0 };
  for (const r of results) counts[r.status] += 1;
  const rowByCode = new Map(rows.map((x) => [x.student_code, x]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="นำเข้ารายชื่อนักเรียนจาก Excel"
        description="ดาวน์โหลดแม่แบบ กรอกรายชื่อ แล้วอัปโหลดเพื่อตรวจสอบก่อนนำเข้า"
        actions={
          <LinkButton href="/api/admin/users/import/template" download variant="secondary" icon="download">
            ดาวน์โหลดแม่แบบ (.xlsx)
          </LinkButton>
        }
      />

      <Card title="ขั้นตอนที่ 1: ตรวจสอบไฟล์" description="ขั้นตอนนี้ยังไม่บันทึกข้อมูลใดๆ">
        <form onSubmit={validate} className="grid gap-3 sm:grid-cols-3" aria-label="ตรวจสอบไฟล์">
          <TextField
            id="i-year"
            label="ปีการศึกษา (พ.ศ.)"
            type="number"
            required
            min={2000}
            max={2700}
            step={1}
            value={year}
            onChange={(e) => setYear(e.target.value)}
          />
          <TextField
            key={fileKey}
            id="i-file"
            label="ไฟล์ .xlsx (ไม่เกิน 5 MB)"
            type="file"
            required
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
            className="sm:col-span-2"
          />
          {error ? (
            <div className="sm:col-span-3">
              <Alert tone="error">{error}</Alert>
            </div>
          ) : null}
          <div className="sm:col-span-3">
            <Button type="submit" icon="check" busy={checking} busyLabel="กำลังตรวจสอบ…" disabled={committing || !file}>
              ตรวจสอบไฟล์
            </Button>
          </div>
        </form>
      </Card>

      {validation ? (
        <section className="space-y-4" aria-label="ผลการตรวจสอบ">
          <h2 className="text-lg font-semibold">ผลการตรวจสอบ</h2>
          <dl className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-line bg-surface p-4">
              <dt className="text-sm text-ink-muted">แถวทั้งหมด</dt>
              <dd className="text-2xl font-semibold tabular-nums">{validation.total_rows}</dd>
            </div>
            <div className="rounded-xl border border-success-200 bg-success-50 p-4">
              <dt className="text-sm text-success-800">แถวที่ถูกต้อง</dt>
              <dd className="text-2xl font-semibold tabular-nums text-success-800">{validation.valid_rows}</dd>
            </div>
            <div
              className={`rounded-xl border p-4 ${
                validation.errors.length > 0 ? "border-danger-200 bg-danger-50" : "border-line bg-surface"
              }`}
            >
              <dt className={`text-sm ${validation.errors.length > 0 ? "text-danger-800" : "text-ink-muted"}`}>ข้อผิดพลาด</dt>
              <dd
                className={`text-2xl font-semibold tabular-nums ${validation.errors.length > 0 ? "text-danger-800" : ""}`}
              >
                {validation.errors.length}
              </dd>
            </div>
          </dl>

          {validation.errors.length > 0 ? (
            <div>
              <h3 className="mb-2 font-semibold">ข้อผิดพลาด</h3>
              <div className={`${tableWrap} max-h-96 overflow-y-auto`}>
                <table className={tableCls}>
                  <caption className="sr-only">ข้อผิดพลาดในไฟล์</caption>
                  <thead className={theadCls}>
                    <tr>
                      <th scope="col" className={thCls}>แถว</th>
                      <th scope="col" className={thCls}>ช่อง</th>
                      <th scope="col" className={thCls}>ข้อความ</th>
                    </tr>
                  </thead>
                  <tbody className={tbodyCls}>
                    {validation.errors.map((er, i) => (
                      <tr key={i}>
                        <td data-label="แถว" className={tdCls}>{er.row}</td>
                        <td data-label="ช่อง" className={tdCls}>{er.field}</td>
                        <td data-label="ข้อความ" className={tdCls}>{er.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {rows.length > 0 ? (
            <div>
              <h3 className="mb-2 font-semibold">ตัวอย่างแถวที่ถูกต้อง</h3>
              <div className={`${tableWrap} max-h-96 overflow-y-auto`}>
                <table className={`${tableCls} min-w-[40rem]`}>
                  <caption className="sr-only">แถวที่ถูกต้อง</caption>
                  <thead className={theadCls}>
                    <tr>
                      <th scope="col" className={thCls}>รหัสนักเรียน</th>
                      <th scope="col" className={thCls}>ชื่อ-นามสกุล</th>
                      <th scope="col" className={thCls}>ห้อง</th>
                      <th scope="col" className={thCls}>ระดับชั้น</th>
                      <th scope="col" className={thCls}>หมายเหตุ</th>
                    </tr>
                  </thead>
                  <tbody className={tbodyCls}>
                    {rows.map((x) => (
                      <tr key={x.student_code}>
                        <td data-label="รหัสนักเรียน" className={tdCls}>{x.student_code}</td>
                        <td data-label="ชื่อ-นามสกุล" className={tdCls}>{x.full_name}</td>
                        <td data-label="ห้อง" className={tdCls}>{x.classroom}</td>
                        <td data-label="ระดับชั้น" className={tdCls}>{x.grade_level}</td>
                        <td data-label="หมายเหตุ" className={tdCls}>
                          {x.exists ? <Badge tone="pending">มีบัญชีแล้ว (จะอัปเดตห้องเท่านั้น)</Badge> : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <div className="space-y-3">
            {validation.errors.length > 0 && validation.valid_rows > 0 ? (
              <Alert tone="pending">
                มีแถวที่ผิดพลาด การนำเข้าจะดำเนินการเฉพาะแถวที่ถูกต้องเท่านั้น แถวที่ผิดพลาดจะถูกข้าม
              </Alert>
            ) : null}
            {validation.valid_rows === 0 ? (
              <Alert tone="error">ไม่มีแถวที่ถูกต้องสำหรับนำเข้า กรุณาแก้ไขไฟล์ตามข้อผิดพลาดด้านบนแล้วอัปโหลดใหม่</Alert>
            ) : null}
            {!started ? (
              <Button
                icon="upload"
                disabled={validation.valid_rows === 0 || !yearOk || committing}
                onClick={() => commit(0)}
              >
                {`นำเข้า ${validation.valid_rows} รายการ`}
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}

      {started ? (
        <section className="space-y-4" aria-label="ผลการนำเข้า">
          <h2 className="text-lg font-semibold">การนำเข้า</h2>
          <div>
            <progress max={rows.length} value={nextIndex} className="h-3 w-full accent-brand-700" aria-label="ความคืบหน้า" />
            <p className="mt-1 text-sm text-ink-muted" role="status">
              {Math.min(nextIndex, rows.length)} / {rows.length}
              {committing ? " กำลังนำเข้า…" : ""}
            </p>
          </div>
          {commitError ? (
            <Alert tone="error">
              <p>นำเข้าไม่สำเร็จที่รายการ {nextIndex + 1}: {commitError}</p>
              <Button variant="secondary" size="sm" className="mt-2" disabled={committing} onClick={() => commit(nextIndex)}>
                ลองใหม่ (ส่งรายการที่เหลือ)
              </Button>
            </Alert>
          ) : null}

          {results.length > 0 ? (
            <>
              <p className="font-medium">
                สร้างแล้ว {counts.created} · มีบัญชีแล้ว {counts.exists} · ผิดพลาด {counts.error}
              </p>
              {finished || counts.created > 0 ? (
                <Alert tone="pending">
                  <p className="font-medium">
                    รหัสผ่านชั่วคราวจะแสดงเพียงครั้งเดียวในหน้านี้ และจะไม่แสดงอีก กรุณาดาวน์โหลดและเก็บรักษาก่อนออกจากหน้านี้
                  </p>
                  <Button icon="download" className="mt-3" onClick={downloadCsv} disabled={counts.created === 0}>
                    ดาวน์โหลดรหัสผ่าน (CSV)
                  </Button>
                </Alert>
              ) : null}
              <div className={`${tableWrap} max-h-[32rem] overflow-y-auto`}>
                <table className={`${tableCls} min-w-[40rem]`}>
                  <caption className="sr-only">ผลการนำเข้า</caption>
                  <thead className={theadCls}>
                    <tr>
                      <th scope="col" className={thCls}>รหัสนักเรียน</th>
                      <th scope="col" className={thCls}>ชื่อ-นามสกุล</th>
                      <th scope="col" className={thCls}>สถานะ</th>
                      <th scope="col" className={thCls}>รหัสผ่านชั่วคราว</th>
                      <th scope="col" className={thCls}>หมายเหตุ</th>
                    </tr>
                  </thead>
                  <tbody className={tbodyCls}>
                    {results.map((r) => (
                      <tr key={r.student_code}>
                        <td data-label="รหัสนักเรียน" className={tdCls}>{r.student_code}</td>
                        <td data-label="ชื่อ-นามสกุล" className={tdCls}>{rowByCode.get(r.student_code)?.full_name ?? ""}</td>
                        <td data-label="สถานะ" className={tdCls}>
                          <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                        </td>
                        <td data-label="รหัสผ่านชั่วคราว" className={`${tdCls} select-all font-mono text-base`}>{r.temporary_password ?? ""}</td>
                        <td data-label="หมายเหตุ" className={tdCls}>{r.message ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
