import { QuestionImportWizard } from "@/components/teacher/questions/import-wizard";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function Page({ searchParams }: { searchParams: Promise<{ exam_id?: string | string[] }> }) {
  const { exam_id } = await searchParams;
  const value = Array.isArray(exam_id) ? exam_id[0] : exam_id;
  return <QuestionImportWizard examId={value && UUID.test(value) ? value : null} />;
}
