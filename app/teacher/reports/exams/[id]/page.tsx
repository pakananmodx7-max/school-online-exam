import { ExamReportScreen } from "@/components/teacher/reports/exam-report-screen";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ExamReportScreen examId={id} />;
}
