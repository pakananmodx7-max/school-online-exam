"use client";

import { useState, type FormEvent } from "react";
import { api, errorText } from "@/lib/client/api";
import { btnPrimary, btnSecondary, cardCls, errorCls, inputCls, labelCls, noticeCls, tableWrap, tdCls, thCls } from "./ui";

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

function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function ImportWizard() {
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
    <div>
      <h1 className="text-2xl font-semibold">นำเข้ารายชื่อนักเรียนจาก Excel</h1>
      <p className="mt-2 text-sm text-slate-700">
        ดาวน์โหลดแม่แบบ กรอกรายชื่อ แล้วอัปโหลดเพื่อตรวจสอบก่อนนำเข้า{" "}
        <a href="/api/admin/users/import/template" download className="text-blue-700 underline">
          ดาวน์โหลดแม่แบบ (.xlsx)
        </a>
      </p>

      <form onSubmit={validate} className={`${cardCls} mt-4 grid gap-3 sm:grid-cols-3`} aria-label="ตรวจสอบไฟล์">
        <div>
          <label htmlFor="i-year" className={labelCls}>ปีการศึกษา (พ.ศ.)</label>
          <input
            id="i-year"
            type="number"
            required
            min={2000}
            max={2700}
            step={1}
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className={inputCls}
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="i-file" className={labelCls}>ไฟล์ .xlsx (ไม่เกิน 5 MB)</label>
          <input
            key={fileKey}
            id="i-file"
            type="file"
            required
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
            className={inputCls}
          />
        </div>
        {error ? (
          <p role="alert" className={`${errorCls} sm:col-span-3`}>
            {error}
          </p>
        ) : null}
        <div className="sm:col-span-3">
          <button type="submit" className={btnPrimary} disabled={checking || committing || !file}>
            {checking ? "กำลังตรวจสอบ…" : "ตรวจสอบไฟล์"}
          </button>
          <span className="ml-3 text-sm text-slate-600">ขั้นตอนนี้ยังไม่บันทึกข้อมูลใดๆ</span>
        </div>
      </form>

      {validation ? (
        <section className="mt-6" aria-label="ผลการตรวจสอบ">
          <h2 className="text-lg font-semibold">ผลการตรวจสอบ</h2>
          <dl className="mt-2 grid gap-3 sm:grid-cols-3">
            <div className={cardCls}>
              <dt className="text-sm text-slate-600">แถวทั้งหมด</dt>
              <dd className="text-2xl font-semibold tabular-nums">{validation.total_rows}</dd>
            </div>
            <div className={cardCls}>
              <dt className="text-sm text-slate-600">แถวที่ถูกต้อง</dt>
              <dd className="text-2xl font-semibold tabular-nums">{validation.valid_rows}</dd>
            </div>
            <div className={cardCls}>
              <dt className="text-sm text-slate-600">ข้อผิดพลาด</dt>
              <dd className="text-2xl font-semibold tabular-nums">{validation.errors.length}</dd>
            </div>
          </dl>

          {validation.errors.length > 0 ? (
            <>
              <h3 className="mt-4 font-semibold">ข้อผิดพลาด</h3>
              <div className={tableWrap}>
                <table className="w-full">
                  <caption className="sr-only">ข้อผิดพลาดในไฟล์</caption>
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      <th scope="col" className={thCls}>แถว</th>
                      <th scope="col" className={thCls}>ช่อง</th>
                      <th scope="col" className={thCls}>ข้อความ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {validation.errors.map((er, i) => (
                      <tr key={i}>
                        <td className={tdCls}>{er.row}</td>
                        <td className={tdCls}>{er.field}</td>
                        <td className={tdCls}>{er.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}

          {rows.length > 0 ? (
            <>
              <h3 className="mt-4 font-semibold">ตัวอย่างแถวที่ถูกต้อง</h3>
              <div className={`${tableWrap} max-h-96 overflow-y-auto`}>
                <table className="w-full min-w-[40rem]">
                  <caption className="sr-only">แถวที่ถูกต้อง</caption>
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      <th scope="col" className={thCls}>รหัสนักเรียน</th>
                      <th scope="col" className={thCls}>ชื่อ-นามสกุล</th>
                      <th scope="col" className={thCls}>ห้อง</th>
                      <th scope="col" className={thCls}>ระดับชั้น</th>
                      <th scope="col" className={thCls}>หมายเหตุ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((x) => (
                      <tr key={x.student_code}>
                        <td className={tdCls}>{x.student_code}</td>
                        <td className={tdCls}>{x.full_name}</td>
                        <td className={tdCls}>{x.classroom}</td>
                        <td className={tdCls}>{x.grade_level}</td>
                        <td className={tdCls}>{x.exists ? "มีบัญชีแล้ว (จะอัปเดตห้องเท่านั้น)" : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}

          <div className="mt-4">
            {validation.errors.length > 0 && validation.valid_rows > 0 ? (
              <p className="mb-2 text-sm font-medium text-amber-900">
                มีแถวที่ผิดพลาด การนำเข้าจะดำเนินการเฉพาะแถวที่ถูกต้องเท่านั้น แถวที่ผิดพลาดจะถูกข้าม
              </p>
            ) : null}
            {!started ? (
              <button
                type="button"
                className={btnPrimary}
                disabled={validation.valid_rows === 0 || !yearOk || committing}
                onClick={() => commit(0)}
              >
                นำเข้า {validation.valid_rows} รายการ
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {started ? (
        <section className="mt-6" aria-label="ผลการนำเข้า">
          <h2 className="text-lg font-semibold">การนำเข้า</h2>
          <div className="mt-2">
            <progress max={rows.length} value={nextIndex} className="w-full" aria-label="ความคืบหน้า" />
            <p className="text-sm text-slate-700" role="status">
              {Math.min(nextIndex, rows.length)} / {rows.length}
              {committing ? " กำลังนำเข้า…" : ""}
            </p>
          </div>
          {commitError ? (
            <div role="alert" className={`mt-3 ${errorCls}`}>
              <p>นำเข้าไม่สำเร็จที่รายการ {nextIndex + 1}: {commitError}</p>
              <button type="button" className={`${btnSecondary} mt-2`} disabled={committing} onClick={() => commit(nextIndex)}>
                ลองใหม่ (ส่งรายการที่เหลือ)
              </button>
            </div>
          ) : null}

          {results.length > 0 ? (
            <>
              <p className="mt-3 text-sm">
                สร้างแล้ว {counts.created} · มีบัญชีแล้ว {counts.exists} · ผิดพลาด {counts.error}
              </p>
              {finished || counts.created > 0 ? (
                <div className={`${noticeCls} mt-3 border border-amber-300 !bg-amber-50 !text-amber-900`}>
                  <p className="font-medium">
                    รหัสผ่านชั่วคราวจะแสดงเพียงครั้งเดียวในหน้านี้ และจะไม่แสดงอีก กรุณาดาวน์โหลดและเก็บรักษาก่อนออกจากหน้านี้
                  </p>
                  <button type="button" className={`${btnPrimary} mt-2`} onClick={downloadCsv} disabled={counts.created === 0}>
                    ดาวน์โหลดรหัสผ่าน (CSV)
                  </button>
                </div>
              ) : null}
              <div className={`${tableWrap} max-h-[32rem] overflow-y-auto`}>
                <table className="w-full min-w-[40rem]">
                  <caption className="sr-only">ผลการนำเข้า</caption>
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      <th scope="col" className={thCls}>รหัสนักเรียน</th>
                      <th scope="col" className={thCls}>ชื่อ-นามสกุล</th>
                      <th scope="col" className={thCls}>สถานะ</th>
                      <th scope="col" className={thCls}>รหัสผ่านชั่วคราว</th>
                      <th scope="col" className={thCls}>หมายเหตุ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {results.map((r) => (
                      <tr key={r.student_code}>
                        <td className={tdCls}>{r.student_code}</td>
                        <td className={tdCls}>{rowByCode.get(r.student_code)?.full_name ?? ""}</td>
                        <td className={tdCls}>{STATUS_LABEL[r.status]}</td>
                        <td className={`${tdCls} font-mono`}>{r.temporary_password ?? ""}</td>
                        <td className={tdCls}>{r.message ?? ""}</td>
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
