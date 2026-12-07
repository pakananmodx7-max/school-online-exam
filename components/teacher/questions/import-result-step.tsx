"use client";

import { errorText } from "@/lib/client/api";
import type { ImportCommitResult } from "@/lib/exams/types";
import { Button, LinkButton } from "@/components/ui/button";
import { Card } from "@/components/ui/layout";
import { Alert } from "@/components/ui/states";

export function ImportResultStep({
  result,
  examId,
  onAgain,
}: {
  result: ImportCommitResult;
  examId: string | null;
  onAgain: () => void;
}) {
  return (
    <section aria-label="ผลการนำเข้า" className="space-y-4">
      <Card title="ขั้นตอนที่ 3: ผลการนำเข้า">
        <div className="space-y-3">
          <Alert tone="success">
            <p className="text-base font-medium">บันทึกข้อสอบ {result.created} ข้อเข้าคลังแล้ว</p>
          </Alert>
          {examId ? (
            result.added_to_exam ? (
              <Alert tone="success">เพิ่มข้อสอบเหล่านี้ต่อท้ายในข้อสอบที่กำลังจัดทำแล้ว</Alert>
            ) : (
              <Alert tone="pending">
                ข้อสอบอยู่ในคลังเรียบร้อยแล้ว แต่ยังเพิ่มเข้าข้อสอบที่กำลังจัดทำไม่ได้
                {result.exam_error ? ` (${errorText({ code: "VALIDATION_ERROR", message: "", details: { reason: result.exam_error } })})` : ""}{" "}
                กลับไปที่ข้อสอบแล้วเลือกข้อสอบจากคลังเพื่อเพิ่มด้วยตนเอง
              </Alert>
            )
          ) : null}
          <div className="flex flex-wrap gap-2">
            {examId ? <LinkButton href={`/teacher/exams/${examId}`}>กลับไปที่ข้อสอบ</LinkButton> : null}
            <LinkButton href="/teacher/questions" variant={examId ? "secondary" : "primary"}>
              ไปที่คลังข้อสอบ
            </LinkButton>
            <Button variant="secondary" onClick={onAgain}>
              นำเข้าเพิ่ม
            </Button>
          </div>
        </div>
      </Card>
    </section>
  );
}
