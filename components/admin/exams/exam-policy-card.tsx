"use client";

import { Card } from "@/components/ui/layout";
import { PolicyForm } from "./policy-form";

export function ExamPolicyCard({ examId }: { examId: string }) {
  return (
    <Card title="นโยบายปลดล็อกของข้อสอบนี้" description="กำหนดว่านักเรียนถูกล็อกข้อสอบแล้วปลดล็อกได้กี่ครั้ง และใครเป็นผู้ออกรหัส">
      <PolicyForm endpoint={`/api/admin/exams/${examId}/policy`} />
    </Card>
  );
}
