import type { ReactNode } from "react";
import { Button, Spinner } from "./button";
import { Icon, type IconName } from "./icons";

export function LoadingState({ label = "กำลังโหลดข้อมูล…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 rounded-xl border border-line bg-surface px-4 py-10 text-ink-muted">
      <Spinner className="size-5 text-brand-600" />
      <span>{label}</span>
    </div>
  );
}

export function EmptyState({
  icon = "inbox",
  title,
  description,
  action,
}: {
  icon?: IconName;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-300 bg-surface px-4 py-10 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
        <Icon name={icon} className="size-6" />
      </div>
      <p className="mt-3 font-medium text-ink">{title}</p>
      {description ? <p className="mt-1 max-w-md text-sm text-ink-muted">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center rounded-xl border border-danger-200 bg-danger-50 px-4 py-8 text-center">
      <Icon name="alert" className="size-6 text-danger-700" />
      <p className="mt-2 font-medium text-danger-800">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
          ลองใหม่
        </Button>
      ) : null}
    </div>
  );
}

/** Inline message under a form. Use the toast for feedback after an action on a list. */
export function Alert({ tone, children }: { tone: "error" | "success" | "pending" | "info"; children: ReactNode }) {
  const map = {
    error: { cls: "border-danger-200 bg-danger-50 text-danger-800", icon: "alert" },
    success: { cls: "border-success-200 bg-success-50 text-success-800", icon: "check" },
    pending: { cls: "border-pending-200 bg-pending-50 text-pending-800", icon: "info" },
    info: { cls: "border-brand-200 bg-brand-50 text-brand-900", icon: "info" },
  } as const;
  const { cls, icon } = map[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-sm ${cls}`}>
      <Icon name={icon} className="mt-0.5 size-5" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
