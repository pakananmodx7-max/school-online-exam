import { StudentReportScreen } from "@/components/teacher/reports/student-report-screen";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <StudentReportScreen studentId={id} />;
}
