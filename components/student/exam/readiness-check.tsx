"use client";

import { useEffect, useState } from "react";
import { Button, LinkButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { api } from "@/lib/client/api";
import type { StudentExamList } from "@/lib/exams/types";
import { runDeviceCheck, saveDeviceCheck } from "@/components/student/device-check/run-check";

export type Readiness = { fullscreen: boolean; visibility: boolean; storage: boolean };

type Row = { key: string; ok: boolean | null; info?: boolean; label: string; fix?: string };

const clockFmt = new Intl.DateTimeFormat("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, timeZone: "Asia/Bangkok" });

export function ReadinessCheck({
  examId,
  starting,
  error,
  onBegin,
}: {
  examId: string;
  starting: boolean;
  error: string | null;
  onBegin: (r: Readiness) => void;
}) {
  const [checked, setChecked] = useState<{
    fullscreen: boolean;
    visibility: boolean;
    storage: boolean;
    online: boolean | null;
    skewSeconds: number | null;
    serverClock: string | null;
    title: string | null;
    resume: boolean;
  } | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [outcome, r] = await Promise.all([runDeviceCheck(), api<StudentExamList>("/api/student/exams")]);
      if (cancelled) return;
      const exam = r.ok ? r.data.items.find((e) => e.id === examId) : undefined;
      setChecked({
        fullscreen: outcome.fullscreen_ok,
        visibility: outcome.visibility_ok,
        storage: outcome.storage_ok,
        online: outcome.connection_ok,
        serverClock: outcome.server_clock ? clockFmt.format(new Date(outcome.server_clock)) : null,
        skewSeconds: outcome.clock_skew_seconds,
        title: exam?.title ?? null,
        resume: exam?.attempt_status === "in_progress" || exam?.attempt_status === "locked",
      });
      if (round === 0 && outcome.connection_ok) void saveDeviceCheck(outcome, examId);
    })();
    return () => {
      cancelled = true;
    };
  }, [examId, round]);

  const rows: Row[] = checked
    ? [
        checked.fullscreen
          ? { key: "fs", ok: true, label: "รองรับโหมดเต็มจอ" }
          : { key: "fs", ok: true, info: true, label: "อุปกรณ์นี้ไม่รองรับโหมดเต็มจอ ระบบจะตรวจการออกจากหน้าสอบแทน" },
        checked.visibility
          ? { key: "vis", ok: true, label: "ระบบตรวจการออกจากหน้าสอบทำงานได้" }
          : { key: "vis", ok: false, label: "เบราว์เซอร์นี้ตรวจการออกจากหน้าสอบไม่ได้", fix: "ลองเปิดด้วย Chrome หรือ Safari รุ่นล่าสุด" },
        checked.storage
          ? { key: "st", ok: true, label: "เก็บคำตอบไว้ในเครื่องได้" }
          : { key: "st", ok: false, label: "เก็บข้อมูลในเครื่องไม่ได้", fix: "ปิดโหมดส่วนตัว (Private/Incognito) แล้วเปิดหน้านี้ใหม่" },
        checked.online
          ? { key: "net", ok: true, label: "เชื่อมต่ออินเทอร์เน็ตได้" }
          : { key: "net", ok: false, label: "เชื่อมต่อระบบไม่ได้", fix: "ตรวจสอบ Wi-Fi แล้วกด “ตรวจอีกครั้ง”" },
        checked.skewSeconds !== null
          ? {
              key: "clock",
              ok: true,
              info: true,
              label: `ระบบใช้เวลาของเซิร์ฟเวอร์ (เวลาในเครื่องต่างจากเซิร์ฟเวอร์ ${Math.abs(checked.skewSeconds)} วินาที, เซิร์ฟเวอร์ ${checked.serverClock} น.)`,
            }
          : { key: "clock", ok: true, info: true, label: "ระบบใช้เวลาของเซิร์ฟเวอร์" },
      ]
    : [];

  const canStart = checked !== null && checked.online === true && !starting;
  const resume = checked?.resume ?? false;

  return (
    <main className="mx-auto min-h-dvh max-w-2xl px-4 py-6 sm:py-10">
      <h1 className="text-2xl font-semibold text-ink">เตรียมพร้อมก่อนเข้าสอบ</h1>
      {checked?.title ? <p className="mt-1 break-words text-ink-muted">{checked.title}</p> : null}

      <section aria-label="กติกาการสอบ" className="mt-5 rounded-xl border border-brand-200 bg-brand-50 p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-brand-900">กติกาการสอบ</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-base text-ink">
          <li>อยู่ที่หน้านี้ตลอดเวลาที่สอบ</li>
          <li>อยู่ในโหมดเต็มจอ (ถ้าอุปกรณ์รองรับ)</li>
          <li>ถ้าออกจากหน้าสอบ ข้อสอบจะถูกล็อก ต้องใช้รหัสจากครูเพื่อปลดล็อก (เวลาสอบยังเดินต่อ)</li>
          <li>ห้ามรีเฟรชหรือปิดหน้าสอบ ถ้าทำ ข้อสอบจะถูกล็อกทันที และต้องใช้รหัสจากครูเพื่อปลดล็อก (คำตอบที่บันทึกไว้ยังอยู่ครบ)</li>
        </ol>
        <p className="mt-2 text-base text-ink">ถ้าอินเทอร์เน็ตหลุด ไม่ต้องรีเฟรช รอให้กลับมาเชื่อมต่อเอง คำตอบจะถูกส่งให้อัตโนมัติ</p>
      </section>

      <section aria-label="ผลการตรวจอุปกรณ์" className="mt-5 rounded-xl border border-line bg-surface p-4 sm:p-5">
        <h2 className="text-lg font-semibold text-ink">ตรวจอุปกรณ์</h2>
        {!checked ? (
          <p role="status" className="mt-2 text-ink-muted">กำลังตรวจอุปกรณ์…</p>
        ) : (
          <ul className="mt-2 space-y-2">
            {rows.map((r) => (
              <li key={r.key} className="flex items-start gap-2 text-base">
                <Icon name={r.ok ? (r.info ? "info" : "check") : "alert"} className={`mt-0.5 size-5 shrink-0 ${r.ok ? (r.info ? "text-brand-700" : "text-success-700") : "text-danger-700"}`} />
                <div className="min-w-0 break-words">
                  <p className={r.ok ? "text-ink" : "font-medium text-danger-800"}>
                    <span className="sr-only">{r.ok ? (r.info ? "ข้อมูล: " : "ผ่าน: ") : "ต้องแก้ไข: "}</span>
                    {r.label}
                  </p>
                  {r.fix ? <p className="text-sm text-ink-muted">{r.fix}</p> : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        {checked && checked.online !== true ? (
          <Button variant="secondary" className="mt-3" onClick={() => { setChecked(null); setRound((n) => n + 1); }}>
            ตรวจอีกครั้ง
          </Button>
        ) : null}
      </section>

      {error ? (
        <div role="alert" className="mt-5 rounded-lg border border-danger-200 bg-danger-50 p-4 text-danger-800">
          <p className="font-medium">{error}</p>
          <LinkButton href="/student" variant="secondary" className="mt-3">
            กลับหน้าตารางสอบ
          </LinkButton>
        </div>
      ) : null}

      <Button
        size="lg"
        className="mt-6 w-full"
        disabled={!canStart}
        busy={starting}
        busyLabel="กำลังเข้าสอบ…"
        onClick={() => checked && onBegin({ fullscreen: checked.fullscreen, visibility: checked.visibility, storage: checked.storage })}
      >
        {resume ? "กลับเข้าสอบ" : "เริ่มทำข้อสอบ"}
      </Button>
    </main>
  );
}
