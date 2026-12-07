import { LinkButton } from "@/components/ui/button";

export function ReviewLink({ id, label = "ตรวจและพิจารณา", variant = "primary" }: { id: string; label?: string; variant?: "primary" | "secondary" }) {
  return (
    <LinkButton href={`/admin/exams/${id}`} variant={variant} size="sm">
      {label}
    </LinkButton>
  );
}
