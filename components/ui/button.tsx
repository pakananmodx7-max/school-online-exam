import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./icons";
import { buttonSizes, buttonVariants } from "./styles";

type Variant = keyof typeof buttonVariants;
type Size = keyof typeof buttonSizes;

export function buttonClass(variant: Variant = "primary", size: Size = "md", extra = "") {
  return `${buttonVariants[variant]} ${buttonSizes[size]} ${extra}`.trim();
}

export function Button({
  variant = "primary",
  size = "md",
  icon,
  busy,
  busyLabel,
  className = "",
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  /** Shows a spinner and blocks clicks (prevents double submits). */
  busy?: boolean;
  busyLabel?: string;
}) {
  return (
    <button type={type} disabled={disabled || busy} className={buttonClass(variant, size, className)} {...rest}>
      {busy ? <Spinner /> : icon ? <Icon name={icon} className={size === "sm" ? "size-4" : "size-5"} /> : null}
      <span>{busy && busyLabel ? busyLabel : children}</span>
    </button>
  );
}

export function LinkButton({
  href,
  variant = "primary",
  size = "md",
  icon,
  className = "",
  children,
  download,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  className?: string;
  children: ReactNode;
  download?: boolean;
}) {
  const content = (
    <>
      {icon ? <Icon name={icon} className={size === "sm" ? "size-4" : "size-5"} /> : null}
      <span>{children}</span>
    </>
  );
  // File downloads must bypass the client router.
  return download ? (
    <a href={href} download className={buttonClass(variant, size, className)}>
      {content}
    </a>
  ) : (
    <Link href={href} className={buttonClass(variant, size, className)}>
      {content}
    </Link>
  );
}

export function Spinner({ className = "size-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" className={`shrink-0 animate-spin ${className}`}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
