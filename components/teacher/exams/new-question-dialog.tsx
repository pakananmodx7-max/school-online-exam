"use client";

import type { Question, Subject } from "@/lib/exams/types";
import { QuestionEditor } from "@/components/teacher/questions/question-editor";
import { Modal } from "./modal";

export function NewQuestionDialog({
  subjects,
  defaultSubjectId,
  onSaved,
  onClose,
}: {
  subjects: Subject[];
  defaultSubjectId: string;
  onSaved: (question: Question) => void;
  onClose: () => void;
}) {
  return (
    <Modal title="เขียนข้อสอบใหม่" onClose={onClose}>
      <QuestionEditor subjects={subjects} defaultSubjectId={defaultSubjectId} onSaved={onSaved} onCancel={onClose} />
    </Modal>
  );
}
