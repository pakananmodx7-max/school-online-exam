import { LinkButton } from "@/components/ui/button";

export function DownloadLinks({ links, note }: { links: { href: string; label: string }[]; note?: string }) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {links.map((l) => (
          <LinkButton key={l.href} href={l.href} variant="secondary" size="sm" icon="download" download>
            {l.label}
          </LinkButton>
        ))}
      </div>
      {note ? <p className="text-sm text-ink-muted">{note}</p> : null}
    </div>
  );
}
