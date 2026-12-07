import { ExamBuilder } from "@/components/teacher/exams/exam-builder";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExamBuilder examId={id} />;
}
