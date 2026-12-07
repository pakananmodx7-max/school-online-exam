import { ReadinessScreen } from "@/components/teacher/readiness/readiness-screen";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ReadinessScreen examId={id} />;
}
