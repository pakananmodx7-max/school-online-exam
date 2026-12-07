"use client";

import { Card, PageHeader } from "@/components/ui/layout";
import { PolicyForm } from "./policy-form";

export function ExamPolicySettings() {
  return (
    <div className="space-y-4">
      <PageHeader title="นโยบายปลดล็อกเริ่มต้น" description="ค่านี้จะถูกคัดลอกไปยังข้อสอบที่สร้างใหม่ ข้อสอบที่มีอยู่แล้วไม่เปลี่ยน" />
      <Card>
        <PolicyForm endpoint="/api/admin/settings/exam-policy" />
      </Card>
    </div>
  );
}
