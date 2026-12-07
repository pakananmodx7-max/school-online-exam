import { GradingScreen } from "@/components/teacher/grading/grading-screen";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <GradingScreen examId={id} />;
}
