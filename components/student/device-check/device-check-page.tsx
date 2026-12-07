"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icons";
import { Card, PageHeader } from "@/components/ui/layout";
import { Alert } from "@/components/ui/states";
import { formatDateTime } from "@/lib/exams/labels";
import type { DeviceCheckSaved } from "@/lib/exams/types";
import { type CheckOutcome, runDeviceCheck, saveDeviceCheck } from "./run-check";

type Row = { key: string; ok: boolean; info?: boolean; label: string; detail?: string; fix?: string };

function buildRows(o: CheckOutcome, saved: DeviceCheckSaved | null): Row[] {
  const rows: Row[] = [];
  if (saved) rows.push({ key: "dev", ok: true, label: `อุปกรณ์: ${saved.browser} บน ${saved.os}` });
  if (saved?.device_type === "phone") {
    rows.push({ key: "phone", ok: false, label: "โทรศัพท์มือถือไม่รองรับการสอบ", fix: "กรุณาใช้คอมพิวเตอร์ โน้ตบุ๊ก Chromebook หรือ iPad" });
  }
  rows.push(
    o.fullscreen_ok
      ? { key: "fs", ok: true, label: "โหมดเต็มจอ: รองรับ" }
      : { key: "fs", ok: true, info: true, label: "โหมดเต็มจอ: อุปกรณ์นี้ไม่รองรับโหมดเต็มจอ ระบบจะตรวจการออกจากหน้าสอบแทน" },
    o.visibility_ok
      ? { key: "vis", ok: true, label: "ตรวจการออกจากหน้าสอบ: ทำงานได้" }
      : { key: "vis", ok: false, label: "ตรวจการออกจากหน้าสอบ: เบราว์เซอร์นี้ตรวจไม่ได้", fix: "ลองเปิดด้วย Chrome หรือ Safari รุ่นล่าสุด" },
    o.storage_ok
      ? { key: "st", ok: true, label: "เก็บคำตอบในเครื่อง: ทำได้" }
      : { key: "st", ok: false, label: "เก็บคำตอบในเครื่อง: เก็บข้อมูลในเครื่องไม่ได้", fix: "ปิดโหมดส่วนตัว (Private/Incognito) แล้วเปิดหน้านี้ใหม่" },
  );
  if (o.connection_ok) {
    const slow = o.latency_ms !== null && o.latency_ms > 1500;
    rows.push({
      key: "net", ok: true,
      label: "การเชื่อมต่อ: เชื่อมต่อระบบได้",
      detail: o.latency_ms !== null ? `ความหน่วง ${o.latency_ms} มิลลิวินาที` : undefined,
      fix: slow ? "อินเทอร์เน็ตค่อนข้างช้า" : undefined,
    });
  } else {
    rows.push({ key: "net", ok: false, label: "การเชื่อมต่อ: เชื่อมต่อระบบไม่ได้", fix: "ตรวจสอบ Wi-Fi แล้วกด “ตรวจอีกครั้ง”" });
  }
  rows.push({
    key: "clock", ok: true, info: true,
    label: o.clock_skew_seconds !== null
      ? `เวลา: ระบบใช้เวลาของเซิร์ฟเวอร์ เวลาในเครื่องต่างกัน ${Math.abs(o.clock_skew_seconds)} วินาที`
      : "เวลา: ระบบใช้เวลาของเซิร์ฟเวอร์",
  });
  return rows;
}

export function DeviceCheckPage() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ outcome: CheckOutcome; saved: DeviceCheckSaved | null } | null>(null);

  async function start() {
    setBusy(true);
    const outcome = await runDeviceCheck();
    const saved = await saveDeviceCheck(outcome);
    setResult({ outcome, saved });
    setBusy(false);
  }

  const rows = result ? buildRows(result.outcome, result.saved) : [];

  return (
    <>
      <PageHeader title="ตรวจความพร้อมของอุปกรณ์" description="ตรวจก่อนวันสอบ เพื่อให้ครูทราบว่าอุปกรณ์ของคุณพร้อม" />
      <div className="space-y-5">
        <Button size="lg" className="w-full sm:w-auto" busy={busy} busyLabel="กำลังตรวจ…" onClick={start}>
          {result ? "ตรวจอีกครั้ง" : "เริ่มตรวจอุปกรณ์"}
        </Button>

        {result ? (
          <Card>
            {result.saved ? (
              <p
                data-testid="device-result"
                className={`flex items-center gap-2 text-lg font-semibold ${result.saved.ready ? "text-success-800" : "text-danger-800"}`}
              >
                <Icon name={result.saved.ready ? "check" : "alert"} className="size-6 shrink-0" />
                <span className="min-w-0 break-words">{result.saved.ready ? "อุปกรณ์พร้อมสำหรับการสอบ" : "ต้องแก้ไขก่อนสอบ"}</span>
              </p>
            ) : (
              <Alert tone="error">บันทึกผลตรวจไม่สำเร็จ กรุณาลองอีกครั้ง</Alert>
            )}
            <ul className="mt-4 space-y-2">
              {rows.map((r) => (
                <li key={r.key} className="flex items-start gap-2 text-base">
                  <Icon name={r.ok ? (r.info ? "info" : "check") : "alert"} className={`mt-0.5 size-5 shrink-0 ${r.ok ? (r.info ? "text-brand-700" : "text-success-700") : "text-danger-700"}`} />
                  <div className="min-w-0 break-words">
                    <p className={r.ok ? "text-ink" : "font-medium text-danger-800"}>
                      <span className="sr-only">{r.ok ? (r.info ? "ข้อมูล: " : "ผ่าน: ") : "ต้องแก้ไข: "}</span>
                      {r.label}
                    </p>
                    {r.detail ? <p className="text-sm text-ink-muted">{r.detail}</p> : null}
                    {r.fix ? <p className={`text-sm ${r.ok ? "text-pending-800" : "text-ink-muted"}`}>{r.fix}</p> : null}
                  </div>
                </li>
              ))}
            </ul>
            {result.saved ? (
              <p className="mt-4 text-sm text-ink-muted">
                บันทึกผลตรวจแล้วเมื่อ {formatDateTime(result.saved.checked_at)} ครูจะเห็นผลนี้
              </p>
            ) : null}
          </Card>
        ) : null}

        <section aria-label="กติกาวันสอบ" className="rounded-xl border border-brand-200 bg-brand-50 p-4 sm:p-5">
          <h2 className="text-lg font-semibold text-brand-900">กติกาวันสอบ</h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-base text-ink">
            <li>อยู่ที่หน้านี้ตลอดเวลาที่สอบ</li>
            <li>อยู่ในโหมดเต็มจอ (ถ้าอุปกรณ์รองรับ)</li>
            <li>ถ้าออกจากหน้าสอบ ข้อสอบจะถูกล็อก ต้องใช้รหัสจากครูเพื่อปลดล็อก (เวลาสอบยังเดินต่อ)</li>
            <li>ห้ามรีเฟรชหรือปิดหน้าสอบ ถ้าทำ ข้อสอบจะถูกล็อกทันที และต้องใช้รหัสจากครูเพื่อปลดล็อก (คำตอบที่บันทึกไว้ยังอยู่ครบ)</li>
          </ol>
        </section>
      </div>
    </>
  );
}
