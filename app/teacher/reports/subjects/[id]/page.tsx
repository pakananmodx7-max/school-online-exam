import { SubjectReportScreen } from "@/components/teacher/reports/subject-report-screen";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SubjectReportScreen subjectId={id} />;
}
