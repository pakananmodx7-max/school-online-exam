import { Badge } from "@/components/ui/badge";

export function ScoreKindBadge({ isFinal }: { isFinal: boolean | null }) {
  if (isFinal === null) return null;
  return isFinal ? <Badge tone="success">คะแนนสุดท้าย</Badge> : <Badge tone="pending">คะแนนชั่วคราว</Badge>;
}
