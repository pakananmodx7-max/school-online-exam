import Link from "next/link";
import { ErrorState } from "@/components/ui/states";
import type { ReportLoadError } from "./use-report";

export function ReportLoadFailure({
  error,
  onRetry,
  notFoundText,
  backHref,
  backLabel,
}: {
  error: ReportLoadError;
  onRetry: () => void;
  notFoundText: string;
  backHref: string;
  backLabel: string;
}) {
  return (
    <div className="space-y-4">
      <ErrorState message={error.notFound ? notFoundText : error.text} onRetry={error.notFound ? undefined : onRetry} />
      <p className="text-center">
        <Link href={backHref} className="inline-flex min-h-11 items-center text-brand-700 hover:underline">
          {backLabel}
        </Link>
      </p>
    </div>
  );
}

export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <p>
      <Link href={href} className="inline-flex min-h-11 items-center text-brand-700 hover:underline">
        {children}
      </Link>
    </p>
  );
}
