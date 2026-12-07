import { ExamRunner } from "@/components/student/exam/exam-runner";

export default async function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExamRunner examId={id} />;
}
