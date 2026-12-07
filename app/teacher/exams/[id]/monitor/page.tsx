import { ExamMonitorScreen } from "@/components/teacher/monitor/exam-monitor-screen";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExamMonitorScreen examId={id} />;
}
