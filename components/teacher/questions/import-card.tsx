"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { validateDraft, hasErrors, type Draft } from "./draft";
import { displayIssues, type ImportCard } from "./import-types";
import { QuestionFields } from "./question-fields";

/** One editable question of the preview. Turns green as soon as it is valid. */
export function ImportCardView({
  card,
  onChange,
  onRemove,
  onRestore,
}: {
  card: ImportCard;
  onChange: (uid: number, draft: Draft) => void;
  onRemove: (uid: number) => void;
  onRestore: (uid: number) => void;
}) {
  const label = `ข้อ ${card.number}`;
  if (card.removed) {
    return (
      <section
        aria-label={`${label} (ลบแล้ว)`}
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm text-ink-muted"
      >
        <span className="min-w-0">{label} ถูกลบออกจากรายการนำเข้าแล้ว</span>
        <Button variant="secondary" size="sm" onClick={() => onRestore(card.uid)}>
          เลิกลบ {label}
        </Button>
      </section>
    );
  }

  const errors = validateDraft(card.draft);
  const bad = hasErrors(errors);
  const issues = displayIssues(card);

  return (
    <section
      aria-label={label}
      className={`rounded-xl border-2 bg-surface p-4 sm:p-5 ${bad ? "border-danger-200" : "border-success-200"}`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-semibold">{label}</h3>
          <Badge tone={bad ? "danger" : "success"}>{bad ? "ต้องแก้ไข" : "พร้อมบันทึก"}</Badge>
          <span className="text-xs text-ink-muted">บรรทัดที่ {card.line}</span>
        </div>
        <Button variant="dangerOutline" size="sm" onClick={() => onRemove(card.uid)} aria-label={`ลบ${label}`}>
          ลบข้อนี้
        </Button>
      </div>

      {issues.length > 0 ? (
        <ul className="mb-3 space-y-1" aria-label={`ปัญหาที่พบใน${label}`}>
          {issues.map((issue, i) => (
            <li
              key={`${issue.code}-${i}`}
              className={`break-words rounded-lg px-3 py-2 text-sm ${
                issue.level === "error"
                  ? "bg-danger-50 text-danger-800"
                  : "bg-pending-50 text-pending-800"
              }`}
            >
              <span className="font-medium">{issue.level === "error" ? "ต้องแก้ไข: " : "โปรดตรวจสอบ: "}</span>
              {issue.message}
            </li>
          ))}
        </ul>
      ) : null}

      <QuestionFields
        idPrefix={`card-${card.uid}`}
        draft={card.draft}
        errors={errors}
        onChange={(d) => onChange(card.uid, d)}
      />
    </section>
  );
}
