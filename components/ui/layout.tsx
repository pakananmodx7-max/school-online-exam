import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { cardCls } from "./styles";

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold text-ink">{title}</h1>
        {description ? <p className="mt-1 text-ink-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function Card({
  title,
  description,
  actions,
  className = "",
  children,
}: {
  title?: string;
  description?: string;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`${cardCls} ${className}`}>
      {title || actions ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title ? <h2 className="text-lg font-semibold text-ink">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-sm text-ink-muted">{description}</p> : null}
          </div>
          {actions}
        </div>
      ) : null}
      {children}
    </section>
  );
}

const tileTones = {
  brand: "bg-brand-50 text-brand-700",
  success: "bg-success-50 text-success-700",
  pending: "bg-pending-50 text-pending-700",
  danger: "bg-danger-50 text-danger-700",
} as const;

export function StatTile({
  label,
  value,
  icon,
  tone = "brand",
  note,
}: {
  label: string;
  value: number | string;
  icon: IconName;
  tone?: keyof typeof tileTones;
  note?: string;
}) {
  return (
    <div className={`${cardCls} flex items-center gap-4`}>
      <div className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${tileTones[tone]}`}>
        <Icon name={icon} className="size-6" />
      </div>
      <dl className="min-w-0">
        <dt className="text-sm text-ink-muted">{label}</dt>
        <dd className="text-2xl font-semibold tabular-nums text-ink">
          {typeof value === "number" ? value.toLocaleString("th-TH") : value}
        </dd>
        {note ? <dd className="text-sm text-ink-muted">{note}</dd> : null}
      </dl>
    </div>
  );
}
