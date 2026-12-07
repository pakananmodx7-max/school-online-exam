import { Badge, type Tone } from "@/components/ui/badge";
import { EXAM_STATUS, VERSION_STATUS } from "@/lib/exams/labels";
import type { ExamStatus, VersionStatus } from "@/lib/exams/types";

/** labels.ts uses "brand"; the Badge component calls the same blue tone "info". */
const toTone = (tone: string): Tone => (tone === "brand" ? "info" : (tone as Tone));

export function ExamStatusBadge({ status }: { status: ExamStatus }) {
  const s = EXAM_STATUS[status];
  return <Badge tone={toTone(s.tone)}>{s.label}</Badge>;
}

export function VersionStatusBadge({ status }: { status: VersionStatus }) {
  const s = VERSION_STATUS[status];
  return <Badge tone={toTone(s.tone)}>{s.label}</Badge>;
}
