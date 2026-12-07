import { ExamReview } from "@/components/admin/exams/exam-review";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExamReview id={id} />;
}
