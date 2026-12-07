import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { requirePageRole } from "@/lib/auth/session";

/** Exam pages have no site header or menu: nothing to click away to. */
export default async function ExamLayout({ children }: { children: ReactNode }) {
  await requirePageRole(["student"]);
  return <ToastProvider>{children}</ToastProvider>;
}
