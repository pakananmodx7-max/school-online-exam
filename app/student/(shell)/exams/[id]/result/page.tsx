import { ResultView } from "@/components/student/result/result-view";

export default async function ResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ResultView examId={id} />;
}
