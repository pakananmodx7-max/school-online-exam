"use client";

import { useEffect, useRef } from "react";
import type { AuditLogItem } from "@/lib/reports/types";
import { auditActionLabel } from "@/lib/admin/audit-labels";
import { formatDateTime } from "@/lib/exams/labels";
import { Button } from "@/components/ui/button";

/** Plain text only: values are React text nodes, nested values are JSON.stringify'd. */
function asText(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="grid gap-1 border-b border-line py-2 sm:grid-cols-3 sm:gap-3">
      <dt className="text-sm text-ink-muted break-words">{label}</dt>
      <dd className={`min-w-0 whitespace-pre-wrap break-words sm:col-span-2 ${mono ? "font-mono text-sm" : ""}`}>{value}</dd>
    </div>
  );
}

export function AuditDetailDialog({ item, onClose }: { item: AuditLogItem; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const current = item;
  const keys = Object.keys(current.detail ?? {});

  return (
    <dialog
      ref={ref}
      aria-labelledby="audit-detail-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-slate-900/50"
    >
      {(
        <div className="p-5 sm:p-6">
          <h2 id="audit-detail-title" className="text-lg font-semibold break-words">
            รายละเอียดเหตุการณ์: {auditActionLabel(current.action)}
          </h2>
          <dl className="mt-3">
            <Row label="เวลา" value={formatDateTime(current.created_at)} />
            <Row label="รหัสเหตุการณ์" value={String(current.id)} mono />
            <Row label="ประเภทข้อมูล (entity_type)" value={current.entity_type} mono />
            <Row label="รหัสข้อมูล (entity_id)" value={current.entity_id ?? "—"} mono />
            <Row label="ที่อยู่ IP" value={current.ip ?? "—"} mono />
          </dl>
          <h3 className="mt-4 font-semibold">ข้อมูลเพิ่มเติม</h3>
          {keys.length === 0 ? (
            <p className="mt-1 text-ink-muted">ไม่มีข้อมูลเพิ่มเติม</p>
          ) : (
            <dl className="mt-1">
              {keys.map((k) => (
                <Row key={k} label={k} value={asText(current.detail[k])} mono />
              ))}
            </dl>
          )}
          <div className="mt-6 flex justify-end">
            <Button variant="secondary" onClick={onClose}>
              ปิด
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
