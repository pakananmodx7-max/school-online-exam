import type { ReactNode } from "react";

/**
 * Status colours used across the whole system:
 *   success (green)  = done, saved, active, submitted
 *   pending (orange) = waiting: for grading, for approval, temporary password, locked
 *   danger  (red)    = suspended, deactivated, failed
 *   info    (blue)   = in progress, scheduled
 *   neutral          = draft, not started
 * Colour is never the only signal: every badge carries text.
 */
const tones = {
  success: "bg-success-50 text-success-800 ring-success-200",
  pending: "bg-pending-50 text-pending-800 ring-pending-200",
  danger: "bg-danger-50 text-danger-800 ring-danger-200",
  info: "bg-brand-50 text-brand-800 ring-brand-200",
  neutral: "bg-slate-100 text-slate-700 ring-slate-200",
} as const;

export type Tone = keyof typeof tones;

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${tones[tone]}`}
    >
      {children}
    </span>
  );
}
